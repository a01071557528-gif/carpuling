import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { EngagementUpdatePayload, ServerEvents } from '@carpuling/shared';
import { DomainEvent, SessionEndedEvent } from '../../common/events';
import { RealtimeService } from '../../common/realtime/realtime.service';
import { REDIS } from '../../infra/redis/redis.module';
import { EngagementTickDto } from './dto/engagement.dto';
import { EngagementLog } from './entities/engagement-log.entity';

const bufferKey = (sessionId: number) => `engagement:buf:${sessionId}`;
const latestKey = (sessionId: number) => `engagement:latest:${sessionId}`;
const FLUSH_SIZE = 200;
const FLUSH_INTERVAL_MS = 30_000;

/**
 * 몰입도 수신 · 집계 (FR-08, 설계서 1-7)
 * 1:N 에 50명이면 5초마다 50건 → 매번 INSERT 하지 않고 Redis 에 모았다가 일괄 저장합니다.
 *  - 30초마다 / 200건마다 / 세션 종료 시 flush
 *  - 멘토 화면 게이지용 최신값은 Redis hash 로 유지
 */
@Injectable()
export class EngagementService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EngagementService.name);
  private readonly activeSessions = new Set<number>();
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(EngagementLog) private readonly logs: Repository<EngagementLog>,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      for (const id of this.activeSessions) {
        this.flush(id).catch((err) => this.logger.error(`flush 실패 (session ${id})`, err));
      }
    }, FLUSH_INTERVAL_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async record(participantId: number, dto: EngagementTickDto) {
    const { sessionId } = dto;
    this.activeSessions.add(sessionId);

    const row = {
      participantId,
      score: dto.score,
      gazeRatio: dto.gazeRatio,
      nodCount: dto.nodCount,
      absentSec: dto.absentSec,
      measuredAt: dto.measuredAt,
    };
    const res = await this.redis
      .multi()
      .rpush(bufferKey(sessionId), JSON.stringify(row))
      .hset(latestKey(sessionId), String(participantId), String(dto.score))
      .exec();
    const length = Number(res?.[0]?.[1] ?? 0);

    const scores = (await this.redis.hvals(latestKey(sessionId))).map(Number);
    const payload: EngagementUpdatePayload = {
      sessionId,
      participantId,
      score: dto.score,
      average: Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(scores.length, 1)),
    };
    this.realtime.toMentor(sessionId, ServerEvents.ENGAGEMENT_UPDATE, payload);

    if (length >= FLUSH_SIZE) await this.flush(sessionId);
  }

  /** Redis 버퍼 → engagement_logs 일괄 INSERT (LRANGE + DEL 을 원자적으로) */
  async flush(sessionId: number) {
    const result = await this.redis.multi().lrange(bufferKey(sessionId), 0, -1).del(bufferKey(sessionId)).exec();
    const raw = (result?.[0]?.[1] as string[] | undefined) ?? [];
    if (raw.length === 0) return;

    const rows = raw.map((r) => {
      const o = JSON.parse(r);
      return this.logs.create({ ...o, measuredAt: new Date(o.measuredAt) });
    });
    await this.logs.insert(rows.flat());
  }

  @OnEvent(DomainEvent.SessionEnded)
  async onSessionEnded(e: SessionEndedEvent) {
    await this.flush(e.sessionId);
    await this.redis.del(latestKey(e.sessionId));
    this.activeSessions.delete(e.sessionId);
  }
}
