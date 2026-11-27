import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ChecklistTerm } from '@carpuling/shared';
import { Receipt } from './receipt.entity';

/** 3-6 checklist_items — 실행 항목 · 이행 여부 */
@Entity('checklist_items')
export class ChecklistItem {
  @PrimaryGeneratedColumn('increment', { name: 'item_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'receipt_id', type: 'bigint' })
  receiptId!: number;

  @ManyToOne(() => Receipt, (r) => r.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'receipt_id' })
  receipt!: Receipt;

  /** 1 ~ 7 (단기 항목이 먼저, 장기 항목이 뒤) */
  @Column({ type: 'smallint' })
  seq!: number;

  /** SHORT = 1주일 안 · 필수, LONG = 1주일 이후 · 선택(해내면 가산점). 예전 항목은 모두 SHORT */
  @Column({ type: 'varchar', length: 5, default: ChecklistTerm.SHORT })
  term!: ChecklistTerm;

  @Column({ type: 'varchar', length: 200 })
  content!: string;

  @Column({ name: 'is_done', type: 'boolean', default: false })
  isDone!: boolean;

  @Column({ name: 'done_at', type: 'timestamptz', nullable: true })
  doneAt!: Date | null;
}
