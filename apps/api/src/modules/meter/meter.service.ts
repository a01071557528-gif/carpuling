import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import {
  MeterExtendedPayload,
  MeterTickPayload,
  MeterWarnPayload,
  ServerEvents,
  SessionStatus,
} from '@carpuling/shared';
import { DomainEvent, SessionEndedEvent, SessionStartedEvent } from '../../common/events';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { REDIS } from '../../infra/redis/redis.module';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Session } from '../session/entities/session.entity';
import {
  EXTEND_MINUTES,
  TICK_INTERVAL_MS,
  WARN_BEFORE_SEC,
  calculateFee,
} from './meter.calculator';

const meterKey = (sessionId: number) => `meter:${sessionId}`;

interface MeterState {
  startedAt: number; // epoch ms (서버 시간 기준)
  allowedMinutes: number;
  warned: boolean;
  baseMinutes: number;
  baseFee: number;
  extraFeePer10min: number;
}

/**
 * 미터기 (FR-05, 설계서 1-7)
 *  - LIVE 전환 시 start() → 10초마다 tick() 으로 meter:tick 브로드캐스트
 *  - 허용 시간 3분 전 meter:warn (멘토 전용) → 멘토가 meter:extend 로 10분 연장 / 정시 종료 선택
 *  - 하차 시 settle() 로 탑승별 정산 요금 확정
 *
 * 상태는 Redis 에 저장하므로 서버가 재시작돼도 이어서 계산됩니다 (onModuleInit 에서 복구).
 * 타이머는 서버 메모리에 있으므로, 서버를 여러 대 띄우면 세션당 한 서버만 tick 하도록 조정이 필요합니다.
 */
@Injectable()
export class MeterService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MeterService.name);
  private readonly timers = new Map<number, NodeJS.Timeout>();

  constructor(
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly realtime: RealtimeService,
  ) {}

  async onModuleInit() {
    const live = await this.sessions.find({ where: { status: SessionStatus.LIVE } });
    for (const s of live) {
      if (await this.redis.exists(meterKey(s.id))) this.startTimer(s.id);
    }
    if (live.length) this.logger.log(`운행 중 세션 ${live.length}건의 미터기 복구`);
  }

  onModuleDestroy() {
    this.timers.forEach((t) => clearInterval(t));
  }

  @OnEvent(DomainEvent.SessionStarted)
  async start(e: SessionStartedEvent) {
    const session = await this.sessions.findOneByOrFail({ id: e.sessionId });
    const state: MeterState = {
      startedAt: e.startedAt.getTime(),
      allowedMinutes: session.baseMinutes,
      warned: false,
      baseMinutes: session.baseMinutes,
      baseFee: session.baseFee,
      extraFeePer10min: session.extraFeePer10min,
    };
    await this.saveState(e.sessionId, state);
    this.startTimer(e.sessionId);
  }

  async tick(sessionId: number) {
    const state = await this.loadState(sessionId);
    if (!state) return this.stopTimer(sessionId);

    const elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);
    const tick: MeterTickPayload = {
      sessionId,
      elapsedSec,
      allowedMinutes: state.allowedMinutes,
      currentFee: calculateFee(state, elapsedSec),
    };
    this.realtime.toSession(sessionId, ServerEvents.METER_TICK, tick);

    const remainingSec = state.allowedMinutes * 60 - elapsedSec;
    if (!state.warned && remainingSec <= WARN_BEFORE_SEC) {
      const warn: MeterWarnPayload = {
        sessionId,
        remainingSec: Math.max(0, remainingSec),
        extraFeePer10min: state.extraFeePer10min,
      };
      this.realtime.toMentor(sessionId, ServerEvents.METER_WARN, warn);
      await this.redis.hset(meterKey(sessionId), 'warned', '1');
    }
  }

  /** 멘토가 추가요금 안내 팝업에서 선택 (extend=false 면 정시 종료 → 아무것도 바꾸지 않음) */
  async extend(sessionId: number, extend: boolean) {
    if (!extend) return { ok: true };
    const state = await this.loadState(sessionId);
    if (!state) return { ok: false };

    const allowedMinutes = state.allowedMinutes + EXTEND_MINUTES;
    await this.redis.hset(meterKey(sessionId), { allowedMinutes: String(allowedMinutes), warned: '0' });
    const payload: MeterExtendedPayload = { sessionId, allowedMinutes };
    this.realtime.toSession(sessionId, ServerEvents.METER_EXTENDED, payload);
    return { ok: true, allowedMinutes };
  }

  /** 1-8 하차: 요금 확정 → session_participants.total_fee */
  @OnEvent(DomainEvent.SessionEnded)
  async settle(e: SessionEndedEvent) {
    this.stopTimer(e.sessionId);
    const session = await this.sessions.findOneByOrFail({ id: e.sessionId });
    if (!session.startedAt) return;

    const elapsedSec = Math.floor((e.endedAt.getTime() - session.startedAt.getTime()) / 1000);
    const totalFee = calculateFee(session, elapsedSec);
    await this.participants.update({ sessionId: e.sessionId }, { totalFee });
    await this.redis.del(meterKey(e.sessionId));
    this.logger.log(`session ${e.sessionId} 정산: ${elapsedSec}초 → ${totalFee}원`);
  }

  private startTimer(sessionId: number) {
    if (this.timers.has(sessionId)) return;
    const timer = setInterval(() => {
      this.tick(sessionId).catch((err) => this.logger.error(`tick 실패 (session ${sessionId})`, err));
    }, TICK_INTERVAL_MS);
    this.timers.set(sessionId, timer);
  }

  private stopTimer(sessionId: number) {
    clearInterval(this.timers.get(sessionId));
    this.timers.delete(sessionId);
  }

  private async saveState(sessionId: number, s: MeterState) {
    await this.redis.hset(meterKey(sessionId), {
      startedAt: String(s.startedAt),
      allowedMinutes: String(s.allowedMinutes),
      warned: s.warned ? '1' : '0',
      baseMinutes: String(s.baseMinutes),
      baseFee: String(s.baseFee),
      extraFeePer10min: String(s.extraFeePer10min),
    });
  }

  private async loadState(sessionId: number): Promise<MeterState | null> {
    const h = await this.redis.hgetall(meterKey(sessionId));
    if (!h.startedAt) return null;
    return {
      startedAt: Number(h.startedAt),
      allowedMinutes: Number(h.allowedMinutes),
      warned: h.warned === '1',
      baseMinutes: Number(h.baseMinutes),
      baseFee: Number(h.baseFee),
      extraFeePer10min: Number(h.extraFeePer10min),
    };
  }
}
