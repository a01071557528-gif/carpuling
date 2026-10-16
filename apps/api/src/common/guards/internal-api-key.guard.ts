import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';

/**
 * AI 서비스(FastAPI) → 백엔드 내부 API 전용 가드.
 * 사용자 JWT 대신 x-internal-key 헤더로 서비스 간 인증을 합니다.
 */
@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const given = ctx.switchToHttp().getRequest().headers['x-internal-key'];
    const expected = this.config.getOrThrow<string>('INTERNAL_API_KEY');
    if (typeof given !== 'string' || given.length !== expected.length) {
      throw new UnauthorizedException('내부 API 키가 올바르지 않습니다.');
    }
    if (!timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
      throw new UnauthorizedException('내부 API 키가 올바르지 않습니다.');
    }
    return true;
  }
}
