import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthUser } from '../../common/decorators/current-user.decorator';

interface JwtPayload {
  sub: number;
  role: AuthUser['role'];
  name: string;
}

export interface KakaoSignupPayload {
  kakaoId: string;
  email: string | null;
  nickname: string | null;
}

/** Access(1h) / Refresh(14d) 토큰 발급 · 검증. HTTP 가드와 소켓 인증이 함께 사용합니다. */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  issue(user: AuthUser) {
    const payload: JwtPayload = { sub: Number(user.userId), role: user.role, name: user.name };
    return {
      accessToken: this.jwt.sign(payload, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.getOrThrow<string>('JWT_ACCESS_TTL') as any,
      }),
      refreshToken: this.jwt.sign(payload, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.config.getOrThrow<string>('JWT_REFRESH_TTL') as any,
      }),
    };
  }

  /**
   * 카카오로 처음 온 사용자가 역할 · 이름을 입력하는 동안 들고 있을 10분짜리 토큰
   * 액세스 토큰과 비밀키를 다르게 해서, 이 토큰으로는 API 를 호출할 수 없게 함
   */
  issueKakaoSignup(payload: KakaoSignupPayload) {
    return this.jwt.sign(payload, { secret: this.kakaoSignupSecret(), expiresIn: '10m' });
  }

  verifyKakaoSignup(token: string): KakaoSignupPayload {
    try {
      const p = this.jwt.verify<KakaoSignupPayload>(token, { secret: this.kakaoSignupSecret() });
      return { kakaoId: String(p.kakaoId), email: p.email ?? null, nickname: p.nickname ?? null };
    } catch {
      throw new UnauthorizedException('가입 시간이 지났습니다. 카카오 로그인을 다시 해 주세요.');
    }
  }

  private kakaoSignupSecret() {
    return `${this.config.getOrThrow<string>('JWT_ACCESS_SECRET')}:kakao-signup`;
  }

  verifyAccess(token: string): AuthUser {
    return this.verify(token, 'JWT_ACCESS_SECRET');
  }

  verifyRefresh(token: string): AuthUser {
    return this.verify(token, 'JWT_REFRESH_SECRET');
  }

  private verify(token: string, secretKey: string): AuthUser {
    try {
      const p = this.jwt.verify<JwtPayload>(token, { secret: this.config.getOrThrow<string>(secretKey) });
      return { userId: Number(p.sub), role: p.role, name: p.name };
    } catch {
      throw new UnauthorizedException('토큰이 유효하지 않습니다.');
    }
  }
}
