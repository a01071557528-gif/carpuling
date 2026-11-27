import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource, In, Repository } from 'typeorm';
import { ChecklistTerm, ReceiptStatus, SessionStatus } from '@carpuling/shared';
import {
  ChecklistSubmittedEvent,
  DomainEvent,
  ReceiptCreatedEvent,
  SessionEndedEvent,
  SpecificityScoredEvent,
  TranscriptsCompletedEvent,
} from '../../common/events';
import { AiClientService } from '../../infra/ai-client/ai-client.service';
import { Jobs, Queues, jobId } from '../../infra/queue/queue.constants';
import { CHECKLIST_WINDOW_DAYS } from '../quality/quality.formula';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import { TranscriptService } from '../transcript/transcript.service';
import { ChecklistCheckDto } from './dto/receipt.dto';
import { ChecklistItem } from './entities/checklist-item.entity';
import { Receipt } from './entities/receipt.entity';
import { Survey } from './entities/survey.entity';

/** AI_MOCK=true: AI 서버가 없어 인식 완료 알림이 안 오므로 예전처럼 하차 10초 뒤 시작 */
const MOCK_SUMMARY_DELAY_MS = 10_000;
/**
 * 실제 AI: 보통은 "인식 완료" 알림을 받는 즉시 시작합니다.
 * 이 시간은 알림이 끝내 안 올 때(아무도 마이크를 안 켰음, AI 서버 꺼짐 등)를 대비한 예비 시작 시각입니다.
 * (44분 녹음 인식 약 40초 — 여러 세션이 GPU 를 줄 서서 써도 넉넉하게)
 */
const TRANSCRIBE_FALLBACK_MS = 10 * 60 * 1000;

/**
 * 영수증: AI 요약 · 체크리스트 발급 · 잠금 해제 · 이행 체크 (FR-09 ~ 11, 13 ~ 14)
 *
 * 체크리스트 (팀 결정 2026-11-27)
 *  - AI 가 단기(1주일 안 · 필수) / 장기(선택) 항목으로 나눠서 만듦
 *  - 영수증 발급 즉시 열리고 7일 동안 체크 가능. 항목을 누를 때마다 바로 저장 → 품질지수 즉시 반영
 *  - 모든 항목(단기 + 장기)을 다 해내면 CLOSED (알림 중단, 품질지수 확정)
 *
 * 요약 작업 시작 시점 (하차 후 녹음 일괄 인식):
 *  - 하차 → 요약 작업을 "10분 뒤"로 예약 (예비)
 *  - AI 가 녹음 인식을 끝내고 POST /internal/transcripts/complete → 예약된 작업을 바로 실행
 *  - AI_MOCK=true 면 예전처럼 하차 10초 뒤 실행
 *
 * 순서 주의: "요약 작업 완료"와 "설문 제출" 중 무엇이 먼저 끝날지 모릅니다.
 *  - 요약이 먼저 → 영수증 LOCKED 로 생성 → 설문 제출 시 unlock()
 *  - 설문이 먼저 → 영수증 생성 시점에 설문이 이미 있으므로 바로 ISSUED 로 생성
 */
@Injectable()
export class ReceiptService {
  private readonly logger = new Logger(ReceiptService.name);
  /** 체크리스트 기간의 "하루" 길이. 시연할 때는 .env CHECKLIST_DAY_MINUTES 를 줄여서 확인 */
  private readonly dayMs: number;
  private readonly aiMock: boolean;

  constructor(
    @InjectRepository(Receipt) private readonly receipts: Repository<Receipt>,
    @InjectRepository(ChecklistItem) private readonly items: Repository<ChecklistItem>,
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @InjectQueue(Queues.AI) private readonly aiQueue: Queue,
    private readonly transcripts: TranscriptService,
    private readonly ai: AiClientService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
    config: ConfigService,
  ) {
    this.dayMs = Number(config.get('CHECKLIST_DAY_MINUTES') ?? 1440) * 60 * 1000;
    this.aiMock = config.get<boolean>('AI_MOCK') ?? true;
  }

  /** 1-8 ②: 하차 즉시 요약 작업을 예약 (응답은 바로 반환, 요약은 비동기) */
  @OnEvent(DomainEvent.SessionEnded)
  async enqueueSummary(e: SessionEndedEvent) {
    if (e.participantIds.length === 0) return;
    // 실제 AI 는 인식 완료 알림(startSummaryNow)이 오면 바로 당겨서 실행. 안 오면 이 시각에 예비로 실행
    const delay = this.aiMock ? MOCK_SUMMARY_DELAY_MS : TRANSCRIBE_FALLBACK_MS;
    await this.aiQueue.add(
      Jobs.SUMMARIZE_SESSION,
      { sessionId: e.sessionId },
      { jobId: jobId.summarize(e.sessionId), delay },
    );
  }

  /** AI 가 하차 후 녹음 인식을 모두 끝냄 → 예약해 둔 요약 작업을 바로 실행 */
  @OnEvent(DomainEvent.TranscriptsCompleted)
  async startSummaryNow(e: TranscriptsCompletedEvent) {
    const session = await this.sessions.findOneBy({ id: e.sessionId });
    if (!session) return;
    // 운행 중 모두 잠깐 나가면 마이크가 다 닫혀 완료 알림이 올 수 있음 → 하차한 세션만 분석
    if (session.status !== SessionStatus.ENDED) {
      this.logger.debug(`session ${e.sessionId}: 운행 중 인식 완료 알림 → 무시 (하차 후 다시 옴)`);
      return;
    }
    const participantCount = await this.participants.count({ where: { sessionId: e.sessionId } });
    if (participantCount === 0) return;

    const id = jobId.summarize(e.sessionId);
    const job = await this.aiQueue.getJob(id);
    if (!job) {
      await this.aiQueue.add(Jobs.SUMMARIZE_SESSION, { sessionId: e.sessionId }, { jobId: id });
    } else if (await job.isDelayed()) {
      await job.promote(); // 예비 대기(10분)를 건너뛰고 바로 실행
    } else if (await job.isFailed()) {
      await job.retry(); // 예전에 실패했던 작업이면 새 대화록으로 다시
    } else {
      return; // 이미 실행 중 · 완료
    }
    this.logger.log(`session ${e.sessionId}: 녹음 인식 완료 → 요약 작업 시작`);
  }

  /** 1-8 ③④: (ReceiptProcessor 가 호출) 멘티별로 AI 분석 → 영수증 + 체크리스트 생성 */
  async issueForSession(sessionId: number) {
    const session = await this.sessions.findOneByOrFail({ id: sessionId });
    const participants = await this.participants.find({ where: { sessionId } });
    const transcript = await this.transcripts.getDecrypted(sessionId, session.mentorId);

    for (const p of participants) {
      // 재시도 시 이미 만든 영수증은 건너뜀 (멱등)
      if (await this.receipts.exists({ where: { participantId: p.id } })) continue;

      const result = await this.ai.analyzeParticipant({
        sessionId,
        participantId: p.id,
        menteeId: p.menteeId,
        destination: p.destination,
        readinessLevel: p.readinessLevel,
        transcript,
      });

      const surveyDone = await this.surveys.exists({ where: { participantId: p.id } });
      // 체크리스트는 영수증 발급 즉시 열림 (7일 동안)
      const checkDueAt = new Date();

      // 단기(필수) 먼저, 장기(선택) 뒤. AI 가 예전 형식(checklist 하나)으로 주면 전부 단기
      const shortItems = (result.shortTermChecklist ?? result.checklist ?? []).slice(0, 5);
      const longItems = (result.longTermChecklist ?? []).slice(0, 3);
      const itemRows = [
        ...shortItems.map((content) => ({ content, term: ChecklistTerm.SHORT })),
        ...longItems.map((content) => ({ content, term: ChecklistTerm.LONG })),
      ];

      const receipt = await this.dataSource.transaction(async (em) => {
        const saved = await em.save(
          em.create(Receipt, {
            participantId: p.id,
            summary: result.summary,
            keyPoints: result.keyPoints.slice(0, 5),
            status: surveyDone ? ReceiptStatus.ISSUED : ReceiptStatus.LOCKED,
            issuedAt: surveyDone ? new Date() : null,
            checkDueAt,
            items: itemRows.map((row, i) =>
              em.create(ChecklistItem, { seq: i + 1, content: row.content.slice(0, 200), term: row.term }),
            ),
          }),
        );
        await em.update(
          SessionParticipant,
          { id: p.id },
          { specificityScore: result.specificityScore, rubricVersion: result.rubricVersion?.slice(0, 20) ?? null },
        );
        return saved;
      });

      this.events.emit(DomainEvent.ReceiptCreated, {
        receiptId: receipt.id,
        participantId: p.id,
        menteeId: p.menteeId,
        checkDueAt,
      } satisfies ReceiptCreatedEvent);
      this.events.emit(DomainEvent.SpecificityScored, { participantId: p.id } satisfies SpecificityScoredEvent);
    }
    this.logger.log(`session ${sessionId}: 영수증 ${participants.length}건 처리 완료`);
  }

  /** 1-8: 설문 제출 → LOCKED → ISSUED (영수증이 아직 없으면 생성 시점에 ISSUED 로 만들어짐) */
  async unlock(participantId: number) {
    await this.receipts.update(
      { participantId, status: ReceiptStatus.LOCKED },
      { status: ReceiptStatus.ISSUED, issuedAt: new Date() },
    );
  }

  /** 내 영수증 목록 (멘티 홈) */
  async listMine(menteeId: number) {
    const participants = await this.participants.find({
      where: { menteeId },
      relations: { session: { mentor: true } },
      order: { joinedAt: 'DESC' },
    });
    if (participants.length === 0) return [];
    const receipts = await this.receipts.find({
      where: { participantId: In(participants.map((p) => p.id)) },
      relations: { items: true },
    });
    const byParticipant = new Map(receipts.map((r) => [r.participantId, r]));
    return participants
      .filter((p) => p.session.endedAt)
      .map((p) => this.toView(p, byParticipant.get(p.id) ?? null));
  }

  /** S-06 / S-07: 탑승 기준 영수증 조회 (요약 생성 중이면 PENDING) */
  async getByParticipant(participantId: number, menteeId: number) {
    const p = await this.participants.findOne({
      where: { id: participantId },
      relations: { session: { mentor: true } },
    });
    if (!p) throw new NotFoundException('탑승 기록을 찾을 수 없습니다.');
    if (p.menteeId !== menteeId) throw new ForbiddenException('본인 영수증만 볼 수 있습니다.');
    const receipt = await this.receipts.findOne({ where: { participantId }, relations: { items: true } });
    return this.toView(p, receipt);
  }

  /**
   * S-08 체크리스트 항목 체크 / 해제 — 누르는 즉시 저장하고 품질지수에 바로 반영
   *  - 영수증 발급 후 7일 동안만 가능 (설문을 내서 영수증이 열린 뒤)
   *  - 모든 항목(단기 + 장기)을 해내면 CLOSED → 알림 중단 · 품질지수 확정
   *  - 실수로 누른 항목은 기간 안에 다시 해제할 수 있음
   */
  async checkItems(receiptId: number, menteeId: number, checks: ChecklistCheckDto[]) {
    const receipt = await this.receipts.findOne({ where: { id: receiptId }, relations: { items: true } });
    if (!receipt) throw new NotFoundException('영수증을 찾을 수 없습니다.');
    const p = await this.participants.findOneByOrFail({ id: receipt.participantId });
    if (p.menteeId !== menteeId) throw new ForbiddenException('본인 영수증만 체크할 수 있습니다.');

    if (receipt.status === ReceiptStatus.LOCKED) throw new BadRequestException('설문을 먼저 제출해 주세요.');
    if (Date.now() < receipt.checkDueAt.getTime()) {
      throw new BadRequestException('아직 체크리스트가 열리지 않았습니다.');
    }
    if (Date.now() >= this.closeAtOf(receipt).getTime()) {
      throw new BadRequestException(`체크 기간(${CHECKLIST_WINDOW_DAYS}일)이 지났습니다.`);
    }

    const byId = new Map(receipt.items.map((i) => [i.id, i]));
    for (const c of checks) {
      if (!byId.has(c.itemId)) throw new BadRequestException('이 영수증의 체크리스트 항목이 아닙니다.');
    }

    const now = new Date();
    const changes = new Map(checks.map((c) => [c.itemId, c.isDone]));
    const items = receipt.items.map((i) => {
      if (!changes.has(i.id)) return i;
      const isDone = changes.get(i.id)!;
      // 이미 체크돼 있던 항목은 처음 체크한 시각을 유지
      return { ...i, isDone, doneAt: isDone ? (i.isDone ? i.doneAt : now) : null };
    });
    const allDone = items.length > 0 && items.every((i) => i.isDone);

    await this.dataSource.transaction(async (em) => {
      for (const i of items) {
        if (!changes.has(i.id)) continue;
        await em.update(ChecklistItem, { id: i.id }, { isDone: i.isDone, doneAt: i.doneAt });
      }
      await em.update(
        Receipt,
        { id: receipt.id },
        { checkedAt: now, status: allDone ? ReceiptStatus.CLOSED : ReceiptStatus.ISSUED },
      );
    });

    // 품질지수 즉시 반영 (QualityService.applyChecklist)
    this.events.emit(DomainEvent.ChecklistSubmitted, {
      receiptId: receipt.id,
      sessionId: p.sessionId,
    } satisfies ChecklistSubmittedEvent);

    const count = (term: ChecklistTerm) => {
      const list = items.filter((i) => (i.term ?? ChecklistTerm.SHORT) === term);
      return { done: list.filter((i) => i.isDone).length, total: list.length };
    };
    return {
      receiptId,
      status: allDone ? ReceiptStatus.CLOSED : ReceiptStatus.ISSUED,
      short: count(ChecklistTerm.SHORT),
      long: count(ChecklistTerm.LONG),
      items: [...items].sort((a, b) => a.seq - b.seq).map((i) => this.itemView(i)),
    };
  }

  /** 체크 마감 = 열린 시각 + 7일 */
  private closeAtOf(r: Receipt) {
    return new Date(r.checkDueAt.getTime() + CHECKLIST_WINDOW_DAYS * this.dayMs);
  }

  private itemView(i: ChecklistItem) {
    return {
      itemId: i.id,
      seq: i.seq,
      content: i.content,
      term: i.term ?? ChecklistTerm.SHORT,
      isDone: i.isDone,
      doneAt: i.doneAt,
    };
  }

  private toView(p: SessionParticipant, receipt: Receipt | null) {
    const s = p.session;
    // 내 미터기 시작 = max(운행 시작, 내 탑승) → 중간 탑승자는 탄 시점부터
    const rideStartedAt =
      s.startedAt && p.joinedAt ? new Date(Math.max(s.startedAt.getTime(), p.joinedAt.getTime())) : s.startedAt;
    const base = {
      participantId: p.id,
      sessionId: s.id,
      title: s.title,
      mentorName: s.mentor?.name,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      rideStartedAt,
      midRide: !!(s.startedAt && p.joinedAt && p.joinedAt > s.startedAt),
      durationMin:
        rideStartedAt && s.endedAt ? Math.round((s.endedAt.getTime() - rideStartedAt.getTime()) / 60000) : null,
      destination: p.destination,
      // 요금: 탈 때 결제한 기본요금 + 하차 후 정산한 연장 요금 = 전체 요금
      paidBaseFee: p.paidBaseFee,
      paidAt: p.paidAt,
      extraFee: p.extraFee,
      totalFee: p.totalFee,
    };
    if (!receipt) return { ...base, status: 'PENDING' as const }; // AI 요약 생성 중

    const locked = receipt.status === ReceiptStatus.LOCKED;
    const items = [...(receipt.items ?? [])].sort((a, b) => a.seq - b.seq);
    return {
      ...base,
      receiptId: receipt.id,
      status: receipt.status,
      checkDueAt: receipt.checkDueAt, // 체크리스트 열린 시각 (= 영수증 발급)
      checkCloseAt: this.closeAtOf(receipt), // 체크 마감 시각 (열린 뒤 7일)
      checkedAt: receipt.checkedAt, // 마지막으로 체크한 시각 (null = 아직 한 번도 안 함)
      issuedAt: receipt.issuedAt,
      // S-06 ④ 잠긴 영수증 미리보기: 내용은 숨기고 항목 수만 노출
      summary: locked ? null : receipt.summary,
      keyPoints: locked ? null : receipt.keyPoints,
      itemCount: items.length,
      items: locked ? null : items.map((i) => this.itemView(i)),
    };
  }
}
