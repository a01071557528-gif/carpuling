import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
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

  /** 1 ~ 5 */
  @Column({ type: 'smallint' })
  seq!: number;

  @Column({ type: 'varchar', length: 200 })
  content!: string;

  @Column({ name: 'is_done', type: 'boolean', default: false })
  isDone!: boolean;

  @Column({ name: 'done_at', type: 'timestamptz', nullable: true })
  doneAt!: Date | null;
}
