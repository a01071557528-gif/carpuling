import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { customAlphabet } from 'nanoid';
import { Brackets, Repository } from 'typeorm';
import { ReceiptStatus, SessionStatus, SessionType, UserRole } from '@carpuling/shared';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { DomainEvent, SessionEndedEvent, SessionStartedEvent } from '../../common/events';
import { REDIS } from '../../infra/redis/redis.module';
import { CHECKLIST_GRACE_DAYS } from '../quality/quality.formula';
import { Receipt } from '../receipt/entities/receipt.entity';
import { CreateSessionDto, JoinSessionDto } from './dto/session.dto';
import { SessionParticipant } from './entities/session-participant.entity';
import { Session } from './entities/session.entity';

// 헷갈리는 문자(0/O, 1/I/l)를 뺀 6자리 호출 코드
const generateInviteCode = customAlphabet('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 6);
const INVITE_TTL_SEC = 60 * 60 * 24;
const inviteKey = (code: string) => `invite:${code}`;
/** 공개 세션 목록 최대 개수 */
const PUBLIC_LIST_LIMIT = 50;

export interface Membership {
  role: 'MENTOR' | 'MENTEE';
  participantId: number | null;
  session: Session;
}

/** 배차(세션 생성) · 승차(입장) · 운행 시작/종료 — FR-01 ~ 04 */
@Injectable()
export class SessionService {
  constructor(
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly events: EventEmitter2,
  ) {}

  /** 1-6 배차: 요금표 검증 → invite_code 발급 → sessions INSERT(WAITING) → Redis 캐싱 */
  async create(mentorId: number, dto: CreateSessionDto) {
    const maxParticipants = dto.type === SessionType.ONE_ON_ONE ? 1 : (dto.maxParticipants ?? 50);

    // 호출 코드 충돌 시 재시도 (6자리 32진수 ≈ 10억 개라 거의 발생하지 않음)
    for (let attempt = 0; attempt < 5; attempt++) {
      const inviteCode = generateInviteCode();
      if (await this.sessions.exists({ where: { inviteCode } })) continue;

      const session = await this.sessions.save(
        this.sessions.create({
          mentorId,
          type: dto.type,
          title: dto.title,
          inviteCode,
          baseMinutes: dto.baseMinutes ?? 40,
          baseFee: dto.baseFee,
          extraFeePer10min: dto.extraFeePer10min ?? 0,
          maxParticipants,
          isPublic: dto.isPublic ?? false,
        }),
      );
      await this.redis.set(inviteKey(inviteCode), String(session.id), 'EX', INVITE_TTL_SEC);
      return { ...session, inviteLink: `/ride/${inviteCode}` };
    }
    throw new ConflictException('호출 코드 생성에 실패했습니다. 다시 시도해 주세요.');
  }

  /** S-03 탑승할 택시 정보: 멘토 프로필 · 요금 · 품질지수 */
  async findByCode(code: string) {
    const cachedId = await this.redis.get(inviteKey(code));
    const session = await this.sessions.findOne({
      where: cachedId ? { id: Number(cachedId) } : { inviteCode: code },
      relations: { mentor: { mentorProfile: true } },
    });
    if (!session) throw new NotFoundException('존재하지 않는 호출 코드입니다.');
    if (session.status === SessionStatus.ENDED) throw new BadRequestException('이미 종료된 운행입니다.');

    const { mentor, ...rest } = session;
    return {
      ...rest,
      mentor: {
        userId: mentor.id,
        name: mentor.name,
        company: mentor.mentorProfile?.company ?? null,
        jobTitle: mentor.mentorProfile?.jobTitle ?? null,
        careerYears: mentor.mentorProfile?.careerYears ?? null,
        cumulativeQi: mentor.mentorProfile?.cumulativeQi ?? 0,
      },
      currentParticipants: await this.participants.count({ where: { sessionId: session.id } }),
    };
  }

  /**
   * 공개 세션 목록 — 멘토를 몰라도 골라서 탑승 (S-00 멘티 홈)
   *   - 공개 + 자리 남음 + (대기 중 | 운행 중인 1:N 합승 = 중간 탑승)
   *   - 내 세션 · 이미 탄 세션은 제외
   *   - 정렬: 멘토 누적 품질지수 높은 순 → 최신 순 ("좋은 멘토가 더 많이 노출")
   */
  async listPublic(userId: number) {
    const rows = await this.sessions
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.mentor', 'm')
      .leftJoinAndSelect('m.mentorProfile', 'mp')
      .loadRelationCountAndMap('s.currentParticipants', 's.participants')
      .where('s.is_public = true')
      .andWhere(
        new Brackets((b) =>
          b
            .where('s.status = :waiting', { waiting: SessionStatus.WAITING })
            .orWhere('(s.status = :live AND s.type = :group)', { live: SessionStatus.LIVE, group: SessionType.GROUP }),
        ),
      )
      .andWhere('s.mentor_id <> :me', { me: userId })
      .andWhere(
        '(SELECT COUNT(*) FROM session_participants p WHERE p.session_id = s.session_id) < s.max_participants',
      )
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM session_participants p2 WHERE p2.session_id = s.session_id AND p2.mentee_id = :me)',
      )
      .orderBy('mp.cumulativeQi', 'DESC', 'NULLS LAST')
      .addOrderBy('s.createdAt', 'DESC')
      .limit(PUBLIC_LIST_LIMIT)
      .getMany();

    const now = Date.now();
    return rows.map((s) => {
      // 공개 세션이라 호출 코드도 내려줌 → 프론트는 /ride/{inviteCode} 탑승 화면을 그대로 사용
      const { mentor, ...rest } = s as Session & { currentParticipants: number };
      return {
        ...rest,
        // 운행 중이면 지금까지 몇 초 지났는지 (화면: "운행 중 12분째")
        elapsedSec: s.status === SessionStatus.LIVE && s.startedAt ? Math.floor((now - s.startedAt.getTime()) / 1000) : null,
        mentor: {
          userId: mentor.id,
          name: mentor.name,
          company: mentor.mentorProfile?.company ?? null,
          jobTitle: mentor.mentorProfile?.jobTitle ?? null,
          careerYears: mentor.mentorProfile?.careerYears ?? null,
          cumulativeQi: mentor.mentorProfile?.cumulativeQi ?? 0,
        },
      };
    });
  }

  /**
   * 1-6 승차: 정원 · 중복 탑승 · 밀린 이행 체크 검사 → participants INSERT(목적지 · 준비도) + 기본요금 가짜 결제
   * 운행 중(LIVE) 탑승은 1:N 합승만 허용 — 미터기는 탄 시점부터 (meterStartedAt)
   */
  async join(sessionId: number, menteeId: number, dto: JoinSessionDto) {
    // 지금 체크할 수 있는(D+14~D+21) 영수증이 남아 있으면 먼저 이행 체크를 하게 함
    const pendingCheck = await this.findPendingChecklist(menteeId);
    if (pendingCheck) {
      throw new BadRequestException({
        message: '지난 운행의 이행 체크를 먼저 해 주세요.',
        receiptId: pendingCheck.id, // 프론트는 이 영수증의 이행 체크 화면(S-08)으로 보내면 돼요
      });
    }

    // 세션 행을 잠그고 정원을 셈 → 공개 목록에서 여러 명이 마지막 자리를 동시에 눌러도 정원을 넘지 않음
    const participant = await this.sessions.manager.transaction(async (em) => {
      const session = await em.findOne(Session, { where: { id: sessionId }, lock: { mode: 'pessimistic_write' } });
      if (!session) throw new NotFoundException('세션을 찾을 수 없습니다.');
      if (session.status === SessionStatus.ENDED) throw new BadRequestException('이미 종료된 운행입니다.');
      if (session.status === SessionStatus.LIVE && session.type !== SessionType.GROUP) {
        throw new BadRequestException('이미 운행 중인 1:1 세션에는 탑승할 수 없습니다.');
      }
      if (Number(session.mentorId) === Number(menteeId)) {
        throw new BadRequestException('본인 세션에는 탑승할 수 없습니다.');
      }
      if (await em.exists(SessionParticipant, { where: { sessionId, menteeId } })) {
        throw new ConflictException('이미 탑승한 세션입니다.');
      }
      const count = await em.count(SessionParticipant, { where: { sessionId } });
      if (count >= session.maxParticipants) throw new ConflictException('정원이 가득 찼습니다.');

      const now = new Date();
      const saved = await em.save(
        em.create(SessionParticipant, {
          sessionId,
          menteeId,
          destination: dto.destination,
          readinessLevel: dto.readinessLevel,
          // 가짜 결제: 실제 PG 연동 없이 탑승 시 기본요금을 "결제 완료"로 기록
          paidBaseFee: session.baseFee,
          paidAt: now,
        }),
      );
      return { saved, session };
    });

    const { saved, session } = participant;
    return {
      ...saved,
      payment: { baseFee: saved.paidBaseFee, paidAt: saved.paidAt, status: 'PAID' as const },
      // 운행 중 탑승이면 내 미터기는 지금부터 (대기 중 탑승이면 운행 시작 시각 = 아직 null)
      meterStartedAt: session.status === SessionStatus.LIVE ? saved.joinedAt : null,
      midRide: session.status === SessionStatus.LIVE,
    };
  }

  /** S-02 ⑤ 운행 시작: WAITING → LIVE (미터기 시작) */
  async start(sessionId: number, mentorId: number) {
    const session = await this.getOrThrow(sessionId);
    if (Number(session.mentorId) !== Number(mentorId)) throw new ForbiddenException('본인 세션만 시작할 수 있습니다.');
    if (session.status !== SessionStatus.WAITING) throw new BadRequestException('대기 중인 세션이 아닙니다.');

    session.status = SessionStatus.LIVE;
    session.startedAt = new Date();
    await this.sessions.save(session);

    this.events.emit(DomainEvent.SessionStarted, {
      sessionId,
      startedAt: session.startedAt,
    } satisfies SessionStartedEvent);
    return session;
  }

  /** 1-8 하차: status → ENDED, 이후 처리는 session.ended 이벤트 구독자들이 담당 */
  async end(sessionId: number, user: AuthUser) {
    const { session, role } = await this.getMembership(sessionId, user.userId);
    // 1:1 은 멘토 · 멘티 누구나 종료 가능, 1:N 합승은 멘토만 종료 (멘티는 room:leave 로 나가기)
    if (session.type === SessionType.GROUP && role !== 'MENTOR') {
      throw new ForbiddenException('합승 세션은 멘토만 종료할 수 있습니다.');
    }
    if (session.status === SessionStatus.ENDED) return session; // 멱등: 두 번 눌러도 안전
    if (session.status !== SessionStatus.LIVE) throw new BadRequestException('운행 중인 세션이 아닙니다.');

    session.status = SessionStatus.ENDED;
    session.endedAt = new Date();
    await this.sessions.save(session);

    const participantIds = (
      await this.participants.find({ where: { sessionId }, select: { id: true } })
    ).map((p) => p.id);

    this.events.emit(DomainEvent.SessionEnded, {
      sessionId,
      mentorId: session.mentorId,
      participantIds,
      endedAt: session.endedAt,
    } satisfies SessionEndedEvent);
    return session;
  }

  /** 멘토: 운행 이력 / 멘티: 탑승 이력 */
  async listMine(user: AuthUser) {
    if (user.role === UserRole.MENTOR) {
      return this.sessions.find({ where: { mentorId: user.userId }, order: { createdAt: 'DESC' } });
    }
    return this.participants.find({
      where: { menteeId: user.userId },
      relations: { session: true },
      order: { joinedAt: 'DESC' },
    });
  }

  async getDetail(sessionId: number, userId: number) {
    const { session } = await this.getMembership(sessionId, userId);
    const participants = await this.participants.find({
      where: { sessionId },
      relations: { mentee: true },
      order: { joinedAt: 'ASC' },
    });
    return {
      ...session,
      participants: participants.map((p) => ({
        participantId: p.id,
        menteeId: p.menteeId,
        name: p.mentee.name,
        destination: p.destination,
        readinessLevel: p.readinessLevel,
        // 중간 탑승자 화면의 "내 요금" 계산용 (미터기 시작 = max(운행 시작, 탑승 시각))
        joinedAt: p.joinedAt,
      })),
    };
  }

  /** 이 사용자가 세션의 멘토인지, 탑승한 멘티인지 확인 (HTTP · 소켓 공용) */
  async getMembership(sessionId: number, userId: number): Promise<Membership> {
    const session = await this.getOrThrow(sessionId);
    if (Number(session.mentorId) === Number(userId)) return { role: 'MENTOR', participantId: null, session };

    const participant = await this.participants.findOne({ where: { sessionId, menteeId: userId } });
    if (!participant) throw new ForbiddenException('이 세션의 참여자가 아닙니다.');
    return { role: 'MENTEE', participantId: participant.id, session };
  }

  /**
   * 이행 체크가 열려 있는데(D+14 이후) 아직 안 한(ISSUED) 영수증 하나
   * D+14 전 · D+21(마감) 이후 영수증은 탑승을 막지 않음
   */
  private findPendingChecklist(menteeId: number) {
    return this.participants.manager
      .getRepository(Receipt)
      .createQueryBuilder('r')
      .innerJoin(SessionParticipant, 'p', 'p.participant_id = r.participant_id')
      .where('p.mentee_id = :menteeId', { menteeId })
      .andWhere('r.status = :status', { status: ReceiptStatus.ISSUED })
      .andWhere('r.check_due_at <= NOW()')
      .andWhere('r.check_due_at > NOW() - make_interval(days => :grace)', { grace: CHECKLIST_GRACE_DAYS })
      .orderBy('r.check_due_at', 'ASC')
      .getOne();
  }

  async getOrThrow(sessionId: number) {
    const session = await this.sessions.findOne({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('세션을 찾을 수 없습니다.');
    return session;
  }
}