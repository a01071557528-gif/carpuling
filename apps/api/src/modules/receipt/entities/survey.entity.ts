import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** 3-5 surveys — 하차 설문 4문항 (5점 척도) · 탑승당 1회 */
@Entity('surveys')
export class Survey {
  @PrimaryGeneratedColumn('increment', { name: 'survey_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'participant_id', type: 'bigint', unique: true })
  participantId!: number;

  @Column({ name: 'q_satisfaction', type: 'smallint' })
  qSatisfaction!: number;

  @Column({ name: 'q_goal', type: 'smallint' })
  qGoal!: number;

  @Column({ name: 'q_clarity', type: 'smallint' })
  qClarity!: number;

  @Column({ name: 'q_recommend', type: 'smallint' })
  qRecommend!: number;

  /** 멘토에게 한마디 — 운행리포트에 익명 반영 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  comment!: string | null;

  @CreateDateColumn({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt!: Date;
}
