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

  /** LOCKED(설문 전) → ISSUED(체크리스트 진행 중) → CLOSED(모든 항목 완료) */
  @Column({ type: 'varchar', length: 10, default: ReceiptStatus.LOCKED })
  status!: ReceiptStatus;

  /** 체크리스트가 열린 시각 = 영수증 발급 시각. 이 시각부터 7일 동안 체크 가능 */
  @Column({ name: 'check_due_at', type: 'timestamptz' })
  checkDueAt!: Date;

  /** 멘티가 마지막으로 항목을 체크(또는 해제)한 시각. null = 아직 한 번도 체크 안 함 → 이행률은 평균으로 채움 */
  @Column({ name: 'checked_at', type: 'timestamptz', nullable: true })
  checkedAt!: Date | null;

  /** 설문 제출(잠금 해제) 시각 */
  @Column({ name: 'issued_at', type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;

  @OneToMany(() => ChecklistItem, (i) => i.receipt, { cascade: ['insert'] })
  items!: ChecklistItem[];
}
