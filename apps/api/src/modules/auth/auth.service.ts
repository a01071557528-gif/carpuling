import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UsersService } from '../users/users.service';
import { KakaoService } from './kakao.service';
import { TokenService } from './token.service';
import { KakaoSignupDto, LoginDto, SignupDto } from './dto/auth.dto';

/** 이메일 제공에 동의하지 않은 카카오 가입자의 email 자리값 (users.email 은 필수 · unique) */
const kakaoPlaceholderEmail = (kakaoId: string) => `kakao_${kakaoId}@kakao.carpuling`;

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
    private readonly kakao: KakaoService,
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
    // 카카오로만 가입한 계정은 비밀번호가 없음
    if (!user?.passwordHash) {
      if (user?.kakaoId) throw new UnauthorizedException('카카오로 가입한 계정입니다. 카카오 로그인을 이용해 주세요.');
      throw new UnauthorizedException('이메일 또는 비밀번호가 올바르지 않습니다.');
    }
    if (!(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('이메일 또는 비밀번호가 올바르지 않습니다.');
    }
    return this.buildLoginResponse(user);
  }

  async refresh(refreshToken: string) {
    const { userId } = this.tokens.verifyRefresh(refreshToken);
    const user = await this.users.getById(userId);
    return this.buildLoginResponse(user);
  }

  /**
   * 카카오 로그인 — 인가 코드로 카카오 사용자를 확인한 뒤
   *   ① 카카오로 가입한 적 있음          → 바로 로그인
   *   ② 같은 인증 이메일의 기존 계정 있음 → 그 계정에 카카오 연결 후 로그인
   *   ③ 처음 온 사용자                   → NEEDS_SIGNUP (역할 · 이름을 받아 /auth/kakao/signup 으로 가입)
   */
  async kakaoLogin(code: string) {
    const profile = await this.kakao.getProfileByCode(code);

    const linked = await this.users.findByKakaoId(profile.kakaoId);
    if (linked) return { status: 'LOGGED_IN' as const, ...this.buildLoginResponse(linked) };

    if (profile.email) {
      const sameEmail = await this.users.findByEmail(profile.email);
      if (sameEmail) {
        if (!sameEmail.kakaoId) await this.users.linkKakao(sameEmail.id, profile.kakaoId);
        return { status: 'LOGGED_IN' as const, ...this.buildLoginResponse(sameEmail) };
      }
    }

    return {
      status: 'NEEDS_SIGNUP' as const,
      signupToken: this.tokens.issueKakaoSignup(profile),
      // 가입 화면에 미리 채워 줄 값
      profile: { nickname: profile.nickname, email: profile.email },
    };
  }

  async kakaoSignup(dto: KakaoSignupDto) {
    const { kakaoId, email } = this.tokens.verifyKakaoSignup(dto.signupToken);

    // 가입 화면에 머무는 동안 다른 탭에서 가입이 끝났을 수 있음 → 그대로 로그인
    const linked = await this.users.findByKakaoId(kakaoId);
    if (linked) return this.buildLoginResponse(linked);

    const finalEmail = email ?? kakaoPlaceholderEmail(kakaoId);
    if (await this.users.findByEmail(finalEmail)) {
      throw new ConflictException('이미 가입된 이메일입니다. 이메일로 로그인해 주세요.');
    }
    const user = await this.users.create({
      email: finalEmail,
      passwordHash: null,
      name: dto.name,
      role: dto.role,
      kakaoId,
      mentorProfile: dto.mentorProfile,
    });
    return this.buildLoginResponse(user);
  }

  private buildLoginResponse(user: { id: number; role: any; name: string; email: string }) {
    const tokens = this.tokens.issue({ userId: user.id, role: user.role, name: user.name });
    return {
      ...tokens,
      // 프론트는 role 로 홈 화면을 분기 (멘토 → 배차 관리, 멘티 → 내 영수증)
      user: { userId: user.id, email: user.email, name: user.name, role: user.role },
    };
  }
}
