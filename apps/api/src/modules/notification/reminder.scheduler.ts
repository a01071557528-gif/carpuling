import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { In, Repository } from 'typeorm';
import { NotificationType } from '@carpuling/shared';
import { DomainEvent, ReceiptCreatedEvent, SessionEndedEvent } from '../../common/events';
import { Jobs, Queues, jobId } from '../../infra/queue/queue.constants';
import { CHECKLIST_GRACE_DAYS, CHECKLIST_LAST_REMIND_AFTER_OPEN_DAYS } from '../quality/quality.formula';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Notification } from './entities/notification.entity';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface NotificationJobData {
  notificationId: number;
}

/** D+21 이행 체크 기한 만료 작업 (알림이 아니라 품질지수 확정용) */
export interface ChecklistFinalizeJobData {
  receiptId: number;
}

/**
 * 알림 예약 (NFR-05: 누락 없는 예약 · 발송)
 *  - notifications 테이블에 PENDING 으로 기록 → BullMQ 지연 작업 등록
 *  - 작업 ID 를 고정해서 같은 알림이 두 번 예약되지 않음 (설계서 1-9 ※)
 *  - 지연 작업은 Redis 에 저장되므로 docker-compose 에서 AOF 영속성을 켜 둠
 *
 * 이행 체크 (팀 결정 2026-11-02)
 *   D+14 이행 체크 열림 알림 → D+20 마지막 알림 → D+21 기한 만료(미제출이면 평균으로 최종 확정)
 */
@Injectable()
export class ReminderScheduler {
  private readonly surveyRemindMs: number;

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @InjectQueue(Queues.NOTIFICATION)
    private readonly queue: Queue<NotificationJobData | ChecklistFinalizeJobData>,
    config: ConfigService,
  ) {
    this.surveyRemindMs = (config.get<number>('SURVEY_REMIND_HOURS') ?? 24) * 60 * 60 * 1000;
  }

  /** 1-8 ※ 설문 미제출 시 24시간 후 리마인드 1회 */
  @OnEvent(DomainEvent.SessionEnded)
  async scheduleSurveyRemind(e: SessionEndedEvent) {
    if (e.participantIds.length === 0) return;
    const participants = await this.participants.find({ where: { id: In(e.participantIds) } });
    for (const p of participants) {
      await this.schedule(
        p.menteeId,
        NotificationType.SURVEY_REMIND,
        p.id,
        new Date(e.endedAt.getTime() + this.surveyRemindMs),
        Jobs.SURVEY_REMIND,
        jobId.surveyRemind(p.id),
      );
    }
  }

  /** 1-9 이행 체크: D+14 열림 알림 · D+20 마지막 알림 · D+21 기한 만료 */
  @OnEvent(DomainEvent.ReceiptCreated)
  async scheduleChecklistRemind(e: ReceiptCreatedEvent) {
    const openAt = e.checkDueAt.getTime();

    // ① D+14: 이행 체크가 열렸어요
    await this.schedule(
      e.menteeId,
      NotificationType.CHECKLIST_D14,
      e.receiptId,
      e.checkDueAt,
      Jobs.CHECKLIST_REMIND,
      jobId.checklistRemind(e.receiptId),
    );

    // ② D+20: 마지막 날이에요 (같은 알림 종류 사용 — 문구를 다르게 하려면 NotificationType 에 새 값 추가)
    await this.schedule(
      e.menteeId,
      NotificationType.CHECKLIST_D14,
      e.receiptId,
      new Date(openAt + CHECKLIST_LAST_REMIND_AFTER_OPEN_DAYS * DAY_MS),
      Jobs.CHECKLIST_REMIND,
      jobId.checklistLastRemind(e.receiptId),
    );

    // ③ D+21: 기한 만료 → 품질지수 최종 확정 (알림 아님)
    const finalizeId = jobId.checklistFinalize(e.receiptId);
    if (!(await this.queue.getJob(finalizeId))) {
      const at = openAt + CHECKLIST_GRACE_DAYS * DAY_MS;
      await this.queue.add(
        Jobs.CHECKLIST_FINALIZE,
        { receiptId: e.receiptId },
        { jobId: finalizeId, delay: Math.max(0, at - Date.now()) },
      );
    }
  }

  private async schedule(
    userId: number,
    type: NotificationType,
    refId: number,
    at: Date,
    jobName: string,
    id: string,
  ) {
    // 이미 같은 작업이 있으면 건너뜀 (이벤트가 두 번 들어와도 안전)
    if (await this.queue.getJob(id)) return;

    const n = await this.notifications.save(this.notifications.create({ userId, type, refId, scheduledAt: at }));
    await this.queue.add(
      jobName,
      { notificationId: n.id },
      { jobId: id, delay: Math.max(0, at.getTime() - Date.now()) },
    );
  }
}