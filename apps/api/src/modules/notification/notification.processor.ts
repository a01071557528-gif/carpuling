import { Processor, WorkerHost } from '@nestjs/bullmq';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { NotificationStatus, NotificationType, ReceiptStatus } from '@carpuling/shared';
import { ChecklistExpiredEvent, DomainEvent } from '../../common/events';
import { Jobs, Queues } from '../../infra/queue/queue.constants';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Survey } from '../receipt/entities/survey.entity';
import { Notification } from './entities/notification.entity';
import { NotificationService } from './notification.service';
import { ChecklistFinalizeJobData, NotificationJobData } from './reminder.scheduler';

/** 예약 시각이 되면 BullMQ 가 실행 (survey-remind, checklist-remind, checklist-finalize) */
@Processor(Queues.NOTIFICATION)
export class NotificationProcessor extends WorkerHost {
  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    private readonly dataSource: DataSource,
    private readonly sender: NotificationService,
    private readonly events: EventEmitter2,
  ) {
    super();
  }

  async process(job: Job<NotificationJobData | ChecklistFinalizeJobData>) {
    // D+21 이행 체크 기한 만료 → 품질지수 확정은 QualityService 가 담당 (이벤트로 알림)
    if (job.name === Jobs.CHECKLIST_FINALIZE) {
      const { receiptId } = job.data as ChecklistFinalizeJobData;
      this.events.emit(DomainEvent.ChecklistExpired, { receiptId } satisfies ChecklistExpiredEvent);
      return;
    }

    const { notificationId } = job.data as NotificationJobData;
    const n = await this.notifications.findOneBy({ id: notificationId });
    if (!n || n.status === NotificationStatus.SENT) return;

    // 그 사이 설문을 이미 냈다면 리마인드는 취소
    if (n.type === NotificationType.SURVEY_REMIND && n.refId) {
      if (await this.surveys.exists({ where: { participantId: n.refId } })) {
        await this.notifications.delete({ id: n.id });
        return;
      }
    }

    // 그 사이 이행 체크를 이미 제출(CLOSED)했다면 D+14 · D+20 알림 취소
    if (n.type === NotificationType.CHECKLIST_D14 && n.refId) {
      const closed = await this.dataSource
        .getRepository(Receipt)
        .exists({ where: { id: n.refId, status: ReceiptStatus.CLOSED } });
      if (closed) {
        await this.notifications.delete({ id: n.id });
        return;
      }
    }

    await this.sender.send(n);
  }
}
