import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 3-5 engagement_logs — 5초 단위 몰입도 */
@Entity('engagement_logs')
@Index('idx_engagement_participant', ['participantId', 'measuredAt'])
export class EngagementLog {
  @PrimaryGeneratedColumn('increment', { name: 'log_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'participant_id', type: 'bigint' })
  participantId!: number;

  /** 0 ~ 100 */
  @Column({ type: 'smallint' })
  score!: number;

  /** 화면 응시 비율 0 ~ 1 */
  @Column({ name: 'gaze_ratio', type: 'numeric', precision: 4, scale: 3 })
  gazeRatio!: number;

  @Column({ name: 'nod_count', type: 'smallint', default: 0 })
  nodCount!: number;

  /** 이탈 시간(초) 0 ~ 5 */
  @Column({ name: 'absent_sec', type: 'smallint', default: 0 })
  absentSec!: number;

  @Column({ name: 'measured_at', type: 'timestamptz' })
  measuredAt!: Date;
}
