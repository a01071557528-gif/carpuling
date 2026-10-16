import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthUser } from '../../common/decorators/current-user.decorator';

interface JwtPayload {
  sub: number;
  role: AuthUser['role'];
  name: string;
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
