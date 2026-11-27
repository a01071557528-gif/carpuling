import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Session } from './session.entity';

/** 3-3 session_participants — 탑승: 멘티 · 목적지 · 준비도 · 발화 구체도 · 정산 요금 */
@Entity('session_participants')
@Unique('uq_participant_session_mentee', ['sessionId', 'menteeId'])
// 성장 판단: "같은 멘티의 직전 탑승"을 빠르게 찾기 위한 인덱스 (설계서 1-10)
@Index('idx_participant_mentee_joined', ['menteeId', 'joinedAt'])
export class SessionParticipant {
  @PrimaryGeneratedColumn('increment', { name: 'participant_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'session_id', type: 'bigint' })
  sessionId!: number;

  @ManyToOne(() => Session, (s) => s.participants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'session_id' })
  session!: Session;

  @Column({ name: 'mentee_id', type: 'bigint' })
  menteeId!: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'mentee_id' })
  mentee!: User;

  /** 목적지(목표) — 10자 이상, AI 요약 · 체크리스트 기준 */
  @Column({ type: 'text' })
  destination!: string;

  /** 준비도 1 ~ 5 */
  @Column({ name: 'readiness_level', type: 'smallint' })
  readinessLevel!: number;

  /** 종료 후 AI 가 측정한 발화 구체도 0 ~ 100 */
  @Column({ name: 'specificity_score', type: 'numeric', precision: 5, scale: 2, nullable: true })
  specificityScore!: number | null;

  /** 구체도를 채점한 기준(루브릭) 버전 — 버전이 다른 탑승끼리는 성장 비교를 하지 않음 */
  @Column({ name: 'rubric_version', type: 'varchar', length: 20, nullable: true })
  rubricVersion!: string | null;

  @CreateDateColumn({ name: 'joined_at', type: 'timestamptz' })
  joinedAt!: Date;

  /** 탑승할 때 결제한 기본요금 (가짜 결제 — 실제 결제 연동 없음) */
  @Column({ name: 'paid_base_fee', type: 'int', nullable: true })
  paidBaseFee!: number | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  /** 하차 시 확정: 이 탑승자의 전체 요금. 중간 탑승자는 탄 시점부터 계산 */
  @Column({ name: 'total_fee', type: 'int', nullable: true })
  totalFee!: number | null;

  /** 하차 시 확정: 하차 후 정산할 연장 요금 = total_fee − paid_base_fee */
  @Column({ name: 'extra_fee', type: 'int', nullable: true })
  extraFee!: number | null;
}
