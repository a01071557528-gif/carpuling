import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UsersService } from '../users/users.service';
import { TokenService } from './token.service';
import { LoginDto, SignupDto } from './dto/auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
  ) {}

  async signup(dto: SignupDto) {
    if (await this.users.findByEmail(dto.email)) {
      throw new ConflictException('이미 가입된 이메일입니다.');
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.users.create({ ...dto, passwordHash });
    return this.buildLoginResponse(user);
  }

  async login(dto: LoginDto) {
    const user = await this.users.findByEmailWithPassword(dto.email);
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('이메일 또는 비밀번호가 올바르지 않습니다.');
    }
    return this.buildLoginResponse(user);
  }

  async refresh(refreshToken: string) {
    const { userId } = this.tokens.verifyRefresh(refreshToken);
    const user = await this.users.getById(userId);
    return this.buildLoginResponse(user);
  }

  // TODO(카카오 로그인): 인가 코드 → 카카오 토큰 → 카카오 사용자 정보 → users 조회/생성 → issue()

  private buildLoginResponse(user: { id: number; role: any; name: string; email: string }) {
    const tokens = this.tokens.issue({ userId: user.id, role: user.role, name: user.name });
    return {
      ...tokens,
      // 프론트는 role 로 홈 화면을 분기 (멘토 → 배차 관리, 멘티 → 내 영수증)
      user: { userId: user.id, email: user.email, name: user.name, role: user.role },
    };
  }
}
