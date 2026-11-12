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
import { Repository } from 'typeorm';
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
   * 1-6 승차: 정원 · 중복 탑승 · 밀린 이행 체크 검사 → participants INSERT(목적지 · 준비도)
   * menteeId = 이번 탑승의 손님. 멘티 계정이거나, 멘토 모드를 끈 멘토 계정
   */
  async join(sessionId: number, menteeId: number, dto: JoinSessionDto) {
    const session = await this.getOrThrow(sessionId);
    if (session.status === SessionStatus.ENDED) throw new BadRequestException('이미 종료된 운행입니다.');
    // 멘토가 손님으로 탈 때: 자기가 연 세션에는 탈 수 없음
    if (Number(session.mentorId) === Number(menteeId)) {
      throw new ForbiddenException('본인이 연 세션에는 탑승할 수 없습니다.');
    }

    if (await this.participants.exists({ where: { sessionId, menteeId } })) {
      throw new ConflictException('이미 탑승한 세션입니다.');
    }

    // 지금 체크할 수 있는(D+14~D+21) 영수증이 남아 있으면 먼저 이행 체크를 하게 함
    const pendingCheck = await this.findPendingChecklist(menteeId);
    if (pendingCheck) {
      throw new BadRequestException({
        message: '지난 운행의 이행 체크를 먼저 해 주세요.',
        receiptId: pendingCheck.id, // 프론트는 이 영수증의 이행 체크 화면(S-08)으로 보내면 돼요
      });
    }

    const count = await this.participants.count({ where: { sessionId } });
    if (count >= session.maxParticipants) throw new ConflictException('정원이 가득 찼습니다.');

    // NOTE: 동시에 여러 명이 마지막 자리를 노리면 정원을 넘을 수 있습니다.
    // 1:N 에서 문제가 되면 트랜잭션 + SELECT ... FOR UPDATE 로 바꾸세요.
    return this.participants.save(
      this.participants.create({
        sessionId,
        menteeId,
        destination: dto.destination,
        readinessLevel: dto.readinessLevel,
      }),
    );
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

  /**
   * 멘토: 운행 이력 / 멘티: 탑승 이력
   * @param as 'rider' 면 역할과 상관없이 손님으로 탄 이력 (멘토 모드를 끈 멘토 계정용)
   */
  async listMine(user: AuthUser, as?: 'driver' | 'rider') {
    if (user.role === UserRole.MENTOR && as !== 'rider') {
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