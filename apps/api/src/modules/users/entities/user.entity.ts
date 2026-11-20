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

  /** bcrypt 해시 — 기본 조회에서 제외 (로그인 시에만 addSelect). 카카오로만 가입한 계정은 null */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false, nullable: true })
  passwordHash!: string | null;

  /**
   * 카카오 회원번호 (카카오 로그인 연결 시). bigint 는 pg 드라이버가 문자열로 돌려주므로 string
   * 이메일을 못 받은 카카오 가입자는 email 에 `kakao_<회원번호>@kakao.carpuling` 자리값을 넣음
   */
  @Column({ name: 'kakao_id', type: 'bigint', unique: true, nullable: true })
  kakaoId!: string | null;

  @Column({ type: 'varchar', length: 30 })
  name!: string;

  @Column({ type: 'varchar', length: 10 })
  role!: UserRole;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @OneToOne(() => MentorProfile, (p) => p.user)
  mentorProfile?: MentorProfile;
}
