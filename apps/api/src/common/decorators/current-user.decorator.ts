import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { UserRole } from '@carpuling/shared';

/** JWT에서 꺼낸 로그인 사용자 정보 */
export interface AuthUser {
  userId: number;
  role: UserRole;
  name: string;
}

/** 컨트롤러에서 @CurrentUser() user: AuthUser 로 사용 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
