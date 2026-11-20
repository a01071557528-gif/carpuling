import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SessionStatus, SessionType } from '@carpuling/shared';
import { User } from '../../users/entities/user.entity';
import { SessionParticipant } from './session-participant.entity';

/** 3-3 sessions — 배차: 세션 유형 · 호출 코드 · 요금표 · 상태 */
@Entity('sessions')
export class Session {
  @PrimaryGeneratedColumn('increment', { name: 'session_id', type: 'bigint' })
  id!: number;

  @Column({ name: 'mentor_id', type: 'bigint' })
  mentorId!: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'mentor_id' })
  mentor!: User;

  @Column({ type: 'varchar', length: 10 })
  type!: SessionType;

  @Column({ type: 'varchar', length: 100 })
  title!: string;

  /** 호출 코드 nanoid(6) */
  @Column({ name: 'invite_code', type: 'varchar', length: 10, unique: true })
  inviteCode!: string;

  @Column({ type: 'varchar', length: 10, default: SessionStatus.WAITING })
  status!: SessionStatus;

  @Column({ name: 'base_minutes', type: 'smallint', default: 40 })
  baseMinutes!: number;

  @Column({ name: 'base_fee', type: 'int' })
  baseFee!: number;

  @Column({ name: 'extra_fee_per_10min', type: 'int', default: 0 })
  extraFeePer10min!: number;

  /**
   * 공개 세션: 공개 목록(GET /sessions/public)에 노출돼 누구나 탑승
   * 비공개 세션: 호출 코드(초대 링크)를 받은 사람만 탑승 — 멘토가 배차 요청 때 선택
   */
  @Column({ name: 'is_public', type: 'boolean', default: false })
  isPublic!: boolean;

  /** 1:1 은 1, 1:N 은 최대 50 */
  @Column({ name: 'max_participants', type: 'smallint', default: 1 })
  maxParticipants!: number;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
  endedAt!: Date | null;

  /** 설계서에는 없지만 운행 이력 정렬용으로 추가 */
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @OneToMany(() => SessionParticipant, (p) => p.session)
  participants!: SessionParticipant[];
}
