import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { NotificationStatus, NotificationType } from '@carpuling/shared';

/** 3-7 notifications — 예약 · 발송 이력 (알림함) */
@Entity('notifications')
@Index('idx_notification_user', ['userId', 'scheduledAt'])
export class Notification {
  @PrimaryGeneratedColumn('increment', { name: 'notification_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'user_id', type: 'bigint' })
  userId!: number;

  @Column({ type: 'varchar', length: 20 })
  type!: NotificationType;

  /** CHECKLIST_D14 → receipt_id, SURVEY_REMIND → participant_id */
  @Column({ name: 'ref_id', type: 'bigint', nullable: true })
  refId!: number | null;

  @Column({ name: 'scheduled_at', type: 'timestamptz' })
  scheduledAt!: Date;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'varchar', length: 10, default: NotificationStatus.PENDING })
  status!: NotificationStatus;
}
