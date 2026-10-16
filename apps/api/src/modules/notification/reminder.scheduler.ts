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
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Notification } from './entities/notification.entity';

export interface NotificationJobData {
  notificationId: number;
}

/**
 * 알림 예약 (NFR-05: 누락 없는 예약 · 발송)
 *  - notifications 테이블에 PENDING 으로 기록 → BullMQ 지연 작업 등록
 *  - 작업 ID 를 고정해서 같은 알림이 두 번 예약되지 않음 (설계서 1-9 ※)
 *  - 지연 작업은 Redis 에 저장되므로 docker-compose 에서 AOF 영속성을 켜 둠
 */
@Injectable()
export class ReminderScheduler {
  private readonly surveyRemindMs: number;

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @InjectQueue(Queues.NOTIFICATION) private readonly queue: Queue<NotificationJobData>,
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

  /** 1-9 ① D+14 이행 체크 알림 */
  @OnEvent(DomainEvent.ReceiptCreated)
  async scheduleChecklistRemind(e: ReceiptCreatedEvent) {
    await this.schedule(
      e.menteeId,
      NotificationType.CHECKLIST_D14,
      e.receiptId,
      e.checkDueAt,
      Jobs.CHECKLIST_REMIND,
      jobId.checklistRemind(e.receiptId),
    );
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
