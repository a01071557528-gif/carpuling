import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { ReceiptStatus } from '@carpuling/shared';
import { ChecklistItem } from './checklist-item.entity';

/** 3-6 receipts — 영수증: AI 요약 · 발급 상태 · 이행 마감일 */
@Entity('receipts')
export class Receipt {
  @PrimaryGeneratedColumn('increment', { name: 'receipt_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'participant_id', type: 'bigint', unique: true })
  participantId!: number;

  @Column({ type: 'text' })
  summary!: string;

  /** 핵심 포인트 3 ~ 5개 */
  @Column({ name: 'key_points', type: 'jsonb' })
  keyPoints!: string[];

  @Column({ type: 'varchar', length: 10, default: ReceiptStatus.LOCKED })
  status!: ReceiptStatus;

  /** 종료 + 14일 */
  @Column({ name: 'check_due_at', type: 'timestamptz' })
  checkDueAt!: Date;

  /** 설문 제출(잠금 해제) 시각 */
  @Column({ name: 'issued_at', type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;

  @OneToMany(() => ChecklistItem, (i) => i.receipt, { cascade: ['insert'] })
  items!: ChecklistItem[];
}
