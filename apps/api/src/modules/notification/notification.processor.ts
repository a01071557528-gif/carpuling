import { Processor, WorkerHost } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { NotificationStatus, NotificationType, ReceiptStatus } from '@carpuling/shared';
import { ChecklistExpiredEvent, DomainEvent } from '../../common/events';
import { MDC } from '../../common/mdc';
import { Jobs, Queues } from '../../infra/queue/queue.constants';
import { CHECKLIST_WINDOW_DAYS } from '../quality/quality.formula';
import { Receipt } from '../receipt/entities/receipt.entity';
import { Survey } from '../receipt/entities/survey.entity';
import { Notification } from './entities/notification.entity';
import { NotificationService } from './notification.service';
import { ChecklistFinalizeJobData, NotificationJobData } from './reminder.scheduler';

/** 예약 시각이 되면 BullMQ 가 실행 (survey-remind, checklist-remind(7일간 하루 1번), checklist-finalize) */
@Processor(Queues.NOTIFICATION)
export class NotificationProcessor extends WorkerHost {
  private readonly dayMs: number;

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(Survey) private readonly surveys: Repository<Survey>,
    private readonly dataSource: DataSource,
    private readonly sender: NotificationService,
    private readonly events: EventEmitter2,
    config: ConfigService,
  ) {
    super();
    this.dayMs = Number(config.get('CHECKLIST_DAY_MINUTES') ?? 1440) * 60 * 1000;
  }

  async process(job: Job<NotificationJobData | ChecklistFinalizeJobData>) {
    // MDC: 큐 작업마다 메모장 열기 → 로그에 jobId · notificationId / receiptId 가 붙음
    const data = job.data as Partial<NotificationJobData & ChecklistFinalizeJobData>;
    return MDC.run(
      { jobId: job.id, job: job.name, notificationId: data.notificationId, receiptId: data.receiptId },
      () => this.handle(job),
    );
  }

  private async handle(job: Job<NotificationJobData | ChecklistFinalizeJobData>) {
    // 체크리스트 7일 기한 만료 → 품질지수 확정은 QualityService 가 담당 (이벤트로 알림)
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

    // 실행 체크리스트 알림: 보낼 필요가 없으면 취소
    //  - 영수증이 없음 · 아직 설문 전(LOCKED) → 설문 내면 따로 알림이 감
    //  - 모든 항목 완료(CLOSED) · 7일 기한이 지남
    if ((n.type === NotificationType.CHECKLIST_DAILY || n.type === NotificationType.CHECKLIST_D14) && n.refId) {
      const receipt = await this.dataSource.getRepository(Receipt).findOneBy({ id: n.refId });
      const closeAt = receipt ? receipt.checkDueAt.getTime() + CHECKLIST_WINDOW_DAYS * this.dayMs : 0;
      if (
        !receipt ||
        receipt.status === ReceiptStatus.LOCKED ||
        receipt.status === ReceiptStatus.CLOSED ||
        Date.now() >= closeAt
      ) {
        await this.notifications.delete({ id: n.id });
        return;
      }
    }

    await this.sender.send(n);
  }
}
