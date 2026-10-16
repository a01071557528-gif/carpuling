import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { QualityReportStatus } from '@carpuling/shared';

/** 3-7 quality_reports — 운행리포트: 세션 단위 품질지수 구성 점수 */
@Entity('quality_reports')
@Index('idx_quality_mentor', ['mentorId'])
export class QualityReport {
  @PrimaryGeneratedColumn('increment', { name: 'report_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'session_id', type: 'bigint', unique: true })
  sessionId!: number;

  @Column({ name: 'mentor_id', type: 'bigint' })
  mentorId!: number;

  @Column({ name: 'survey_score', type: 'numeric', precision: 5, scale: 2 })
  surveyScore!: number;

  @Column({ name: 'engagement_score', type: 'numeric', precision: 5, scale: 2 })
  engagementScore!: number;

  /** D+14 확정 전 NULL */
  @Column({ name: 'checklist_score', type: 'numeric', precision: 5, scale: 2, nullable: true })
  checklistScore!: number | null;

  /** 멘티의 다음 멘토링 후 반영 */
  @Column({ name: 'growth_score', type: 'numeric', precision: 5, scale: 2, nullable: true })
  growthScore!: number | null;

  @Column({ name: 'total_score', type: 'numeric', precision: 5, scale: 2 })
  totalScore!: number;

  @Column({ type: 'varchar', length: 12, default: QualityReportStatus.PROVISIONAL })
  status!: QualityReportStatus;
}
