import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { UserRole } from '@carpuling/shared';
import { MentorProfileDto } from '../auth/dto/auth.dto';
import { MentorProfile } from './entities/mentor-profile.entity';
import { User } from './entities/user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(MentorProfile) private readonly profiles: Repository<MentorProfile>,
    private readonly dataSource: DataSource,
  ) {}

  findByEmail(email: string) {
    return this.users.findOne({ where: { email } });
  }

  findByEmailWithPassword(email: string) {
    return this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email })
      .getOne();
  }

  async getById(id: number) {
    const user = await this.users.findOne({ where: { id }, relations: { mentorProfile: true } });
    if (!user) throw new NotFoundException('사용자를 찾을 수 없습니다.');
    return user;
  }

  /** 회원 + (멘토라면) 멘토 프로필을 한 트랜잭션으로 생성 */
  create(input: {
    email: string;
    passwordHash: string;
    name: string;
    role: UserRole;
    mentorProfile?: MentorProfileDto;
  }) {
    return this.dataSource.transaction(async (em) => {
      const user = await em.save(
        em.create(User, {
          email: input.email,
          passwordHash: input.passwordHash,
          name: input.name,
          role: input.role,
        }),
      );
      if (input.role === UserRole.MENTOR) {
        await em.save(
          em.create(MentorProfile, {
            mentorId: user.id,
            company: input.mentorProfile?.company ?? null,
            jobTitle: input.mentorProfile?.jobTitle ?? null,
            careerYears: input.mentorProfile?.careerYears ?? null,
          }),
        );
      }
      return user;
    });
  }

  updateMentorProfile(mentorId: number, dto: MentorProfileDto) {
    return this.profiles.update({ mentorId }, dto);
  }
}
