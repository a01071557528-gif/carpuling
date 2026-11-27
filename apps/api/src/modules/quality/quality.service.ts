import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { ChecklistTerm, QualityReportStatus, ReceiptStatus } from '@carpuling/shared';
import {
  ChecklistExpiredEvent,
  ChecklistSubmittedEvent,
  DomainEvent,
  SpecificityScoredEvent,
  SurveySubmittedEvent,
} from '../../common/events';
import { EngagementLog } from '../engagement/entities/engagement-log.entity';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Survey } from '../receipt/entities/survey.entity';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import { MentorProfile } from '../users/entities/mentor-profile.entity';
import { QualityReport } from './entities/quality-report.entity';
import {
  CHECKLIST_WINDOW_DAYS,
  RECENT_LIMIT,
  checklistToScore,
  cumulativeScore,
  growthToScore,
  SPECIFICITY_MDC,
  imputeChecklistScore,
  round2,
  surveyToScore,
  totalScore,
} from './quality.formula';

/**
 * 운행리포트(멘토 품질지수) — FR-12, FR-14, 설계서 1-10 · 팀 결정(2026-11-02) 은 quality.formula.ts 맨 위 참고
 *
 * 신호가 들어오는 시점마다 세션 리포트를 갱신하고, 멘토 누적값을 다시 계산합니다.
 *   하차 직후 설문        → calcSession()     : 설문 · 몰입도 + 이행률(멘토 평균으로 채움) → 임시 점수
 *   체크리스트 항목 체크  → applyChecklist()  : 누를 때마다 바로 실제 이행률로 교체 (영수증 발급 후 7일 동안)
 *   7일 기한 만료         → applyChecklist()  : 끝까지 하나도 안 눌렀으면 평균으로 채운 채 최종 확정
 *   다음 멘토링           → applyGrowth()     : 구체도 성장 → "이전" 멘토의 리포트에 반영
 * 모든 이력이 quality_reports 에 남아 산정 근거를 추적할 수 있습니다 (NFR-08).
 */
@Injectable()
export class QualityService {
  private readonly logger = new Logger(QualityService.name);
  /** 체크리스트 기간의 "하루" 길이 (.env CHECKLIST_DAY_MINUTES, 기본 1440분) */
  private readonly dayMs: number;
  /** 발화 구체도 최소 탐지 변화량 (.env SPECIFICITY_MDC, 기본 8점) */
  private readonly specificityMdc: number;

  constructor(
    @InjectRepository(QualityReport) private readonly reports: Repository<QualityReport>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    @InjectRepository(EngagementLog) private readonly engagementLogs: Repository<EngagementLog>,
    @InjectRepository(Receipt) private readonly receipts: Repository<Receipt>,
    @InjectRepository(MentorProfile) private readonly mentorProfiles: Repository<MentorProfile>,
    config: ConfigService,
  ) {
    this.dayMs = Number(config.get('CHECKLIST_DAY_MINUTES') ?? 1440) * 60 * 1000;
    this.specificityMdc = Number(config.get('SPECIFICITY_MDC') ?? SPECIFICITY_MDC);
  }

  @OnEvent(DomainEvent.SurveySubmitted)
  async onSurvey(e: SurveySubmittedEvent) {
    await this.calcSession(e.sessionId);
  }

  @OnEvent(DomainEvent.ChecklistSubmitted)
  async onChecklist(e: ChecklistSubmittedEvent) {
    await this.applyChecklist(e.sessionId);
  }

  /** 체크리스트 7일 기한 만료 (notification.processor 가 예약 시각에 발행) */
  @OnEvent(DomainEvent.ChecklistExpired)
  async onChecklistExpired(e: ChecklistExpiredEvent) {
    const receipt = await this.receipts.findOneBy({ id: e.receiptId });
    if (!receipt) return;
    const p = await this.participants.findOneBy({ id: receipt.participantId });
    if (p) await this.applyChecklist(p.sessionId);
  }

  @OnEvent(DomainEvent.SpecificityScored)
  async onSpecificity(e: SpecificityScoredEvent) {
    await this.applyGrowth(e.participantId);
  }

  /** 세션 품질지수: 설문 평균 + 몰입도 평균 (1:N 은 멘티 전체 평균) + 이행률(아직 없으면 채움) */
  async calcSession(sessionId: number) {
    const session = await this.sessions.findOneByOrFail({ id: sessionId });
    const participantIds = await this.participantIdsOf(sessionId);

    const survey = await this.surveys
      .createQueryBuilder('s')
      .select('AVG((s.q_satisfaction + s.q_goal + s.q_clarity + s.q_recommend) / 4.0)', 'avg')
      .where('s.participant_id IN (:...ids)', { ids: participantIds })
      .getRawOne<{ avg: number | null }>();

    const engagement = await this.engagementLogs
      .createQueryBuilder('e')
      .select('AVG(e.score)', 'avg')
      .where('e.participant_id IN (:...ids)', { ids: participantIds })
      .getRawOne<{ avg: number | null }>();

    const report =
      (await this.reports.findOne({ where: { sessionId } })) ??
      this.reports.create({ sessionId, mentorId: session.mentorId, checklistScore: null, growthScore: null });

    report.surveyScore = survey?.avg != null ? surveyToScore(Number(survey.avg)) : 0;
    // 몰입도 데이터가 없으면(카메라 OFF · 미연동 등) null → 품질지수에서 빼고 나머지 비중을 100% 로 맞춰 계산
    report.engagementScore = engagement?.avg != null ? round2(Number(engagement.avg)) : null;

    // 임시 점수에도 이행률을 넣음: 아직 제출 전이면 멘토 평균(없으면 전체 평균)으로 채움
    await this.fillChecklist(report);
    await this.saveWithTotal(report);
  }

  /** 체크리스트 항목 체크(누를 때마다) · 7일 기한 만료 때 이행률을 다시 계산 */
  async applyChecklist(sessionId: number) {
    const report = await this.reports.findOne({ where: { sessionId } });
    // 설문이 하나도 없으면 리포트가 없음 → 정책상 그 세션은 품질지수에서 제외
    if (!report) return this.logger.warn(`session ${sessionId}: 리포트 없이 이행 체크가 들어옴 (설문 미제출 세션)`);
    await this.fillChecklist(report);
    await this.saveWithTotal(report);
  }

  /**
   * 세션의 이행률 = 멘티별 이행률의 평균
   *   - 한 번이라도 체크함 → 지금까지 체크한 결과 그대로 (누를 때마다 바로 반영)
   *   - 아직 하나도 안 누름 · 영수증 생성 전 → 멘토 평균 이행률로 채움 (첫 운행이면 전체 평균)
   * 모든 멘티가 "모든 항목을 끝냈거나(CLOSED) 7일이 지났으면" FINAL 로 확정
   */
  private async fillChecklist(report: QualityReport) {
    const participants = await this.participants.find({ where: { sessionId: report.sessionId } });
    if (participants.length === 0) return;

    const receipts = await this.receipts.find({
      where: { participantId: In(participants.map((p) => p.id)) },
      relations: { items: true },
    });
    const byParticipant = new Map(receipts.map((r) => [r.participantId, r]));

    let imputed: number | null = null; // 필요할 때만 한 번 계산
    const getImputed = async (): Promise<number> => {
      if (imputed === null) {
        imputed = imputeChecklistScore(
          await this.avgActualChecklist(report.mentorId),
          await this.avgActualChecklist(null),
        );
      }
      return imputed;
    };

    const scores: number[] = [];
    let anyImputed = false;
    let allSettled = true;

    for (const p of participants) {
      const r = byParticipant.get(p.id);
      const actual = r && this.hasChecked(r) ? this.rateOf(r) : null;
      if (actual !== null) scores.push(actual);
      else {
        scores.push(await getImputed());
        anyImputed = true;
      }
      if (!r || !this.isSettled(r)) allSettled = false;
    }

    report.checklistScore = round2(scores.reduce((a, b) => a + b, 0) / scores.length);
    report.checklistImputed = anyImputed;
    report.status = allSettled ? QualityReportStatus.FINAL : QualityReportStatus.PROVISIONAL;
  }

  /** 멘티가 한 번이라도 체크했는지 (예전 방식으로 제출 완료한 CLOSED 영수증도 포함) */
  private hasChecked(r: Receipt) {
    return r.checkedAt != null || r.status === ReceiptStatus.CLOSED;
  }

  /** 더 바뀌지 않는 영수증: 모든 항목 완료(CLOSED) 또는 7일 기한이 지남 */
  private isSettled(r: Receipt) {
    return r.status === ReceiptStatus.CLOSED || Date.now() >= r.checkDueAt.getTime() + CHECKLIST_WINDOW_DAYS * this.dayMs;
  }

  /** 영수증 하나의 이행률 0~100 — 단기 기본 점수 + 장기 가산점(단기의 2배), 최대 100 (항목이 없으면 null) */
  private rateOf(r: Receipt): number | null {
    const items = r.items ?? [];
    const isLong = (i: { term?: string | null }) => i.term === ChecklistTerm.LONG;
    const short = items.filter((i) => !isLong(i));
    const long = items.filter(isLong);
    return checklistToScore({
      shortDone: short.filter((i) => i.isDone).length,
      shortTotal: short.length,
      longDone: long.filter((i) => i.isDone).length,
      longTotal: long.length,
    });
  }

  /**
   * 확정된 실제 이행률의 평균 — 평균으로 "채운" 값 · 아직 진행 중인 영수증은 섞지 않음
   * @param mentorId 그 멘토의 멘티들만 (null 이면 카풀링 전체)
   * 데이터가 많아지면 SQL 집계로 바꾸세요. (캡스톤 규모에서는 충분)
   */
  private async avgActualChecklist(mentorId: number | null): Promise<number | null> {
    let participantIds: number[] | null = null;
    if (mentorId !== null) {
      const rows = await this.participants.find({ where: { session: { mentorId } }, select: { id: true } });
      if (rows.length === 0) return null;
      participantIds = rows.map((r) => r.id);
    }
    const scope = participantIds ? { participantId: In(participantIds) } : {};
    const checked = await this.receipts.find({
      where: [
        { status: ReceiptStatus.CLOSED, ...scope },
        { checkedAt: Not(IsNull()), ...scope },
      ],
      relations: { items: true },
    });
    const rates = checked
      .filter((r) => this.isSettled(r))
      .map((r) => this.rateOf(r))
      .filter((v): v is number => v !== null);
    return rates.length ? round2(rates.reduce((a, b) => a + b, 0) / rates.length) : null;
  }

  /**
   * 1-10 성장 판단: 이 탑승(현재)의 구체도를 같은 멘티의 직전 탑승과 비교해
   * 직전 탑승의 멘토 리포트에 growth_score 를 반영합니다.
   *  - 두 탑승의 채점 기준(루브릭 버전)이 다르면 점수 눈금이 달라 비교하지 않음
   *  - 변화량이 MDC(8점) 보다 작으면 측정 오차로 보고 "변화 없음(50점)"
   */
  async applyGrowth(participantId: number) {
    const current = await this.participants.findOneByOrFail({ id: participantId });
    if (current.specificityScore == null) return;

    const previous = await this.participants.findOne({
      where: {
        menteeId: current.menteeId,
        id: Not(current.id),
        joinedAt: LessThan(current.joinedAt),
        specificityScore: Not(IsNull()),
      },
      order: { joinedAt: 'DESC' },
    });
    if (!previous || previous.specificityScore == null) return; // 첫 탑승이면 비교 대상 없음

    // 채점 기준이 바뀐 뒤의 점수끼리는 비교하지 않음 (버전 기록이 없는 예전 데이터는 그대로 비교)
    if (current.rubricVersion && previous.rubricVersion && current.rubricVersion !== previous.rubricVersion) {
      this.logger.log(
        `성장 비교 건너뜀: mentee ${current.menteeId} 루브릭 버전 ${previous.rubricVersion} → ${current.rubricVersion}`,
      );
      return;
    }

    const prevReport = await this.reports.findOne({ where: { sessionId: previous.sessionId } });
    if (!prevReport) return; // 직전 세션에 설문이 없어 리포트가 없는 경우

    // numeric 컬럼은 문자열로 읽힐 수 있어 Number() 로 바꿔서 뺌
    const delta = round2(Number(current.specificityScore) - Number(previous.specificityScore));
    const score = growthToScore(delta, this.specificityMdc);
    // 1:N 에서 여러 멘티가 각각 다음 탑승을 하면 평균으로 누적 (임시)
    // numeric 컬럼은 문자열로 읽히므로 Number() 로 바꿔서 더함 ("60.00" + 55 = "60.0055" 방지)
    prevReport.growthScore =
      prevReport.growthScore == null ? score : round2((Number(prevReport.growthScore) + score) / 2);
    await this.saveWithTotal(prevReport);
    this.logger.log(
      `성장 반영: mentee ${current.menteeId} 구체도 ${previous.specificityScore} → ${current.specificityScore} ` +
        `(변화 ${delta}, MDC ${this.specificityMdc}${Math.abs(delta) < this.specificityMdc ? ' 미만 → 변화 없음' : ''}), ` +
        `mentor ${prevReport.mentorId} growth=${prevReport.growthScore}`,
    );
  }

  /** 멘토 누적 품질지수 — 최근 운행일수록 더 크게 반영 (최근 20회, 임시 · 최종 모두 포함) */
  async recalcMentor(mentorId: number) {
    const rows = await this.reports
      .createQueryBuilder('r')
      .innerJoin(Session, 's', 's.session_id = r.session_id')
      .select('r.total_score', 'total')
      .where('r.mentor_id = :mentorId', { mentorId })
      .orderBy('s.ended_at', 'DESC')
      .limit(RECENT_LIMIT)
      .getRawMany<{ total: string | number }>();
    const totalsNewestFirst = rows.map((r) => Number(r.total));
    await this.mentorProfiles.update({ mentorId }, { cumulativeQi: cumulativeScore(totalsNewestFirst) });
  }

  /** S-09 운행리포트 대시보드 */
  async dashboard(mentorId: number) {
    const profile = await this.mentorProfiles.findOneBy({ mentorId });
    const reports = await this.reports
      .createQueryBuilder('r')
      .innerJoin(Session, 's', 's.session_id = r.session_id')
      .select([
        'r.session_id AS "sessionId"',
        's.title AS "title"',
        's.ended_at AS "endedAt"',
        'r.survey_score AS "surveyScore"',
        'r.engagement_score AS "engagementScore"',
        'r.checklist_score AS "checklistScore"',
        // true 면 화면에 "이행 체크 전 · 평균값 적용" 표시
        'r.checklist_imputed AS "checklistImputed"',
        'r.growth_score AS "growthScore"',
        'r.total_score AS "totalScore"',
        // PROVISIONAL = 임시 점수, FINAL = 최종 점수
        'r.status AS "status"',
      ])
      .where('r.mentor_id = :mentorId', { mentorId })
      .orderBy('s.ended_at', 'ASC')
      .getRawMany();

    const avg = (key: string) => {
      const vals = reports.map((r) => r[key]).filter((v) => v != null).map(Number);
      return vals.length ? round2(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    };
    const last = reports.at(-1);
    const prev = reports.at(-2);

    // 멘티 한마디 — 익명 (멘티 정보 없이 내용만)
    const comments = await this.surveys
      .createQueryBuilder('sv')
      .innerJoin(SessionParticipant, 'p', 'p.participant_id = sv.participant_id')
      .innerJoin(Session, 's', 's.session_id = p.session_id')
      .select(['sv.comment AS "comment"', 'sv.submitted_at AS "submittedAt"'])
      .where('s.mentor_id = :mentorId', { mentorId })
      .andWhere('sv.comment IS NOT NULL')
      .orderBy('sv.submitted_at', 'DESC')
      .limit(20)
      .getRawMany();

    return {
      cumulativeQi: profile?.cumulativeQi ?? 0,
      change: last && prev ? round2(Number(last.totalScore) - Number(prev.totalScore)) : null,
      breakdown: {
        engagement: avg('engagementScore'),
        survey: avg('surveyScore'),
        checklist: avg('checklistScore'),
        growth: avg('growthScore'),
      },
      trend: reports,
      comments,
      // TODO: AI 운행 피드백 (FeedbackAnalyzer) — 저장 테이블이 설계서에 없어 추가 논의 필요
    };
  }

  private async saveWithTotal(report: QualityReport) {
    report.totalScore = totalScore({
      engagement: report.engagementScore,
      survey: report.surveyScore,
      checklist: report.checklistScore,
      growth: report.growthScore,
    });
    await this.reports.save(report);
    await this.recalcMentor(report.mentorId);
  }

  private async participantIdsOf(sessionId: number) {
    const rows = await this.participants.find({ where: { sessionId }, select: { id: true } });
    return rows.length ? rows.map((r) => r.id) : [-1]; // 빈 IN () 방지
  }
}
