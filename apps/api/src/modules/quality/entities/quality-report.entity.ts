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

  /** 세션 중 멘티 몰입도. 데이터가 없으면 null (품질지수에서 제외) */
  @Column({ name: 'engagement_score', type: 'numeric', precision: 5, scale: 2, nullable: true })
  engagementScore!: number | null;

  /** 이행률. 제출 전 · 미제출이면 멘토 평균(없으면 전체 평균)으로 채운 값 */
  @Column({ name: 'checklist_score', type: 'numeric', precision: 5, scale: 2, nullable: true })
  checklistScore!: number | null;

  /**
   * true  = checklist_score 에 평균으로 "채운" 값이 섞여 있음 (이행 체크 전 · 미제출)
   * false = 모든 멘티가 실제로 제출한 이행률
   * 화면에 "평균값 적용" 표시용. 평균 계산에는 receipts 의 실제 제출값만 씀
   */
  @Column({ name: 'checklist_imputed', type: 'boolean', default: true })
  checklistImputed!: boolean;

  /** 멘티의 다음 멘토링 후 반영 */
  @Column({ name: 'growth_score', type: 'numeric', precision: 5, scale: 2, nullable: true })
  growthScore!: number | null;

  @Column({ name: 'total_score', type: 'numeric', precision: 5, scale: 2 })
  totalScore!: number;

  /** PROVISIONAL = 임시 점수(화면에 보여 줌), FINAL = 모든 멘티가 제출했거나 기한(D+21)이 지남 */
  @Column({ type: 'varchar', length: 12, default: QualityReportStatus.PROVISIONAL })
  status!: QualityReportStatus;
}
