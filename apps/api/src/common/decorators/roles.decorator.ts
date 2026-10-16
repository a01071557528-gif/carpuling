import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@carpuling/shared';

export const ROLES_KEY = 'roles';
/** @Roles('MENTOR') — 해당 역할만 접근 가능 (JwtAuthGuard + RolesGuard 와 함께 사용) */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
