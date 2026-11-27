import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource, In, Repository } from 'typeorm';
import { NotificationType } from '@carpuling/shared';
import { DomainEvent, ReceiptCreatedEvent, SessionEndedEvent, SurveySubmittedEvent } from '../../common/events';
import { Jobs, Queues, jobId } from '../../infra/queue/queue.constants';
import { CHECKLIST_WINDOW_DAYS } from '../quality/quality.formula';
import { Receipt } from '../receipt/entities/receipt.entity';
import { SessionParticipant } from '../session/entities/session-participant.entity';
import { Notification } from './entities/notification.entity';

export interface NotificationJobData {
  notificationId: number;
}

/** 체크리스트 7일 기한 만료 작업 (알림이 아니라 품질지수 확정용) */
export interface ChecklistFinalizeJobData {
  receiptId: number;
}

/**
 * 알림 예약 (NFR-05: 누락 없는 예약 · 발송)
 *  - notifications 테이블에 PENDING 으로 기록 → BullMQ 지연 작업 등록
 *  - 작업 ID 를 고정해서 같은 알림이 두 번 예약되지 않음 (설계서 1-9 ※)
 *  - 지연 작업은 Redis 에 저장되므로 docker-compose 에서 AOF 영속성을 켜 둠
 *
 * 실행 체크리스트 (팀 결정 2026-11-27)
 *   영수증 발급 즉시 체크리스트가 열리고, 7일 동안 하루 1번 알림 → 7일 뒤 기한 만료(품질지수 확정)
 *   멘티가 모든 항목을 끝내면(CLOSED) 남은 알림은 보내지 않음 (notification.processor 에서 건너뜀)
 */
@Injectable()
export class ReminderScheduler {
  private readonly surveyRemindMs: number;
  /** 체크리스트 기간의 "하루" 길이. 시연할 때는 .env CHECKLIST_DAY_MINUTES 를 줄이면 알림도 그 간격으로 옴 */
  private readonly dayMs: number;

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(SessionParticipant) private readonly participants: Repository<SessionParticipant>,
    @InjectQueue(Queues.NOTIFICATION)
    private readonly queue: Queue<NotificationJobData | ChecklistFinalizeJobData>,
    private readonly dataSource: DataSource,
    config: ConfigService,
  ) {
    this.surveyRemindMs = (config.get<number>('SURVEY_REMIND_HOURS') ?? 24) * 60 * 60 * 1000;
    this.dayMs = Number(config.get('CHECKLIST_DAY_MINUTES') ?? 1440) * 60 * 1000;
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

  /** 1-9 실행 체크리스트: 발급 즉시 · 그 뒤 하루 1번씩 7일 동안 알림 + 7일 뒤 기한 만료 */
  @OnEvent(DomainEvent.ReceiptCreated)
  async scheduleChecklistRemind(e: ReceiptCreatedEvent) {
    const openAt = e.checkDueAt.getTime();

    // ① 0일차(발급 즉시) ~ 6일차: 하루 1번씩 7번
    for (let day = 0; day < CHECKLIST_WINDOW_DAYS; day++) {
      await this.schedule(
        e.menteeId,
        NotificationType.CHECKLIST_DAILY,
        e.receiptId,
        new Date(openAt + day * this.dayMs),
        Jobs.CHECKLIST_REMIND,
        jobId.checklistDaily(e.receiptId, day),
      );
    }

    // ② 7일 뒤: 기한 만료 → 품질지수 최종 확정 (알림 아님)
    const finalizeId = jobId.checklistFinalize(e.receiptId);
    if (!(await this.queue.getJob(finalizeId))) {
      const at = openAt + CHECKLIST_WINDOW_DAYS * this.dayMs;
      await this.queue.add(
        Jobs.CHECKLIST_FINALIZE,
        { receiptId: e.receiptId },
        { jobId: finalizeId, delay: Math.max(0, at - Date.now()) },
      );
    }
  }

  /**
   * 영수증이 설문 전(LOCKED)에 먼저 만들어졌다면 0일차 알림은 건너뛰어졌음
   * → 설문을 내서 영수증이 열리는 순간 "체크리스트가 도착했어요" 알림을 바로 한 번 보냄
   */
  @OnEvent(DomainEvent.SurveySubmitted)
  async notifyChecklistUnlocked(e: SurveySubmittedEvent) {
    const receipt = await this.dataSource.getRepository(Receipt).findOneBy({ participantId: e.participantId });
    if (!receipt) return; // 영수증이 아직 없으면 → 만들어질 때 0일차 알림이 바로 감
    const p = await this.participants.findOneBy({ id: e.participantId });
    if (!p) return;
    await this.schedule(
      p.menteeId,
      NotificationType.CHECKLIST_DAILY,
      receipt.id,
      new Date(),
      Jobs.CHECKLIST_REMIND,
      jobId.checklistUnlocked(receipt.id),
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
