import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@fieldtrack/shared';
import type { AuthedRequest } from './auth.types';

export const IS_PUBLIC = 'ft:public';
export const ROLES = 'ft:roles';
export const ALLOW_EXPIRED = 'ft:allow-expired';
export const IS_PLATFORM = 'ft:platform';
/** Still reachable when the trial or plan has run out, so the dashboard can say why. */
export const AllowExpired = () => SetMetadata(ALLOW_EXPIRED, true);
/** Only the platform super admin's own token; company logins never pass. */
export const Platform = () => SetMetadata(IS_PLATFORM, true);
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const AdminOnly = () => Roles('SUPER_ADMIN', 'ADMIN');
export const Dashboard = () => Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER');
export const Mobile = () => Roles('EMPLOYEE');

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().auth);

export interface ReqMeta {
  ip: string | null;
  userAgent: string | null;
}
export const Meta = createParamDecorator((_: unknown, ctx: ExecutionContext): ReqMeta => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return { ip: req.ip ?? null, userAgent: (req.headers['user-agent'] ?? '').slice(0, 255) || null };
});
