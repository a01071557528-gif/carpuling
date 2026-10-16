import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { NotificationStatus, NotificationType } from '@carpuling/shared';
import { Queues } from '../../infra/queue/queue.constants';
import { Survey } from '../receipt/entities/survey.entity';
import { Notification } from './entities/notification.entity';
import { NotificationService } from './notification.service';
import { NotificationJobData } from './reminder.scheduler';

/** 예약 시각이 되면 BullMQ 가 실행 (checklist-remind, survey-remind) */
@Processor(Queues.NOTIFICATION)
export class NotificationProcessor extends WorkerHost {
  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    private readonly sender: NotificationService,
  ) {
    super();
  }

  async process(job: Job<NotificationJobData>) {
    const n = await this.notifications.findOneBy({ id: job.data.notificationId });
    if (!n || n.status === NotificationStatus.SENT) return;

    // 그 사이 설문을 이미 냈다면 리마인드는 취소
    if (n.type === NotificationType.SURVEY_REMIND && n.refId) {
      if (await this.surveys.exists({ where: { participantId: n.refId } })) {
        await this.notifications.delete({ id: n.id });
        return;
      }
    }
    // TODO: CHECKLIST_D14 인데 이미 이행 체크를 제출(CLOSED)했다면 취소하는 로직도 고려
    await this.sender.send(n);
  }
}
