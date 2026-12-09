import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@fieldtrack/shared';
import type { AuthedRequest } from './auth.types';

export const IS_PUBLIC = 'ft:public';
export const ROLES = 'ft:roles';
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
