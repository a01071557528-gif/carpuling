import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

/** 3-2 mentor_profiles — 회사 · 직무 · 경력 · 누적 품질지수 */
@Entity('mentor_profiles')
export class MentorProfile {
  @PrimaryColumn({ name: 'mentor_id', type: 'bigint' })
  mentorId!: number;

  @OneToOne(() => User, (u) => u.mentorProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'mentor_id' })
  user!: User;

  @Column({ type: 'varchar', length: 50, nullable: true })
  company!: string | null;

  @Column({ name: 'job_title', type: 'varchar', length: 50, nullable: true })
  jobTitle!: string | null;

  @Column({ name: 'career_years', type: 'smallint', nullable: true })
  careerYears!: number | null;

  /** 누적 품질지수 (운행리포트) — QualityService.recalcMentor() 가 갱신 */
  @Column({ name: 'cumulative_qi', type: 'numeric', precision: 5, scale: 2, default: 0 })
  cumulativeQi!: number;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
