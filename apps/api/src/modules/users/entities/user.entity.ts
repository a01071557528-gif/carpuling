import { Column, CreateDateColumn, Entity, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { UserRole } from '@carpuling/shared';
import { MentorProfile } from './mentor-profile.entity';

/** 3-2 users — 멘토 · 멘티 공통 계정 */
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('increment', { name: 'user_id', type: 'bigint' })
  id!: number;

  @Column({ type: 'varchar', length: 100, unique: true })
  email!: string;

  /** bcrypt 해시 — 기본 조회에서 제외 (로그인 시에만 addSelect) */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 30 })
  name!: string;

  @Column({ type: 'varchar', length: 10 })
  role!: UserRole;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @OneToOne(() => MentorProfile, (p) => p.user)
  mentorProfile?: MentorProfile;
}
