import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { TokenService } from '../../modules/auth/token.service';

/** Authorization: Bearer <accessToken> 검증 후 req.user 에 AuthUser 를 넣습니다. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('토큰이 없습니다.');
    req.user = this.tokens.verifyAccess(header.slice(7));
    return true;
  }
}
