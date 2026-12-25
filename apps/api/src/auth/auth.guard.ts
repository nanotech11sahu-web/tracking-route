import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@fieldtrack/shared';
import { AppError } from '../common/errors';
import { ALLOW_EXPIRED, IS_PLATFORM, IS_PUBLIC, ROLES } from './decorators';
import { CompanyAccessService } from '../tenancy/company-access.service';
import type { AuthedRequest } from './auth.types';
import { DeviceBindingService } from './device-binding.service';
import { TokensService } from './tokens.service';

const REQUEST_SKEW_LIMIT_MS = 5 * 60 * 1000;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly tokens: TokensService, private readonly bindings: DeviceBindingService, private readonly companies: CompanyAccessService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) throw new AppError('UNAUTHENTICATED', 'Please log in');
    if (this.reflector.getAllAndOverride<boolean>(IS_PLATFORM, targets)) {
      req.platformAdminId = await this.tokens.verifyPlatform(header.slice(7));
      return true;
    }
    const who = await this.tokens.verifyAccess(header.slice(7));
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (!roles || !roles.includes(who.role)) throw new AppError('FORBIDDEN', 'You are not allowed to do this');
    if (!this.reflector.getAllAndOverride<boolean>(ALLOW_EXPIRED, targets)) await this.companies.assertAllowed(who.companyId, who.kind);
    if (who.kind === 'EMPLOYEE') {
      const headerDevice = String(req.headers['x-device-id'] ?? '');
      const b = await this.bindings.binding(who.id);
      if (b.status !== 'ACTIVE') throw new AppError('ACCOUNT_INACTIVE', 'Your account is not active. Contact your admin.');
      if (!headerDevice || headerDevice !== who.deviceId || headerDevice !== b.deviceId) {
        throw new AppError('DEVICE_NOT_BOUND', 'This account is linked to another phone. Ask your admin to reset the device.');
      }
      const t = Number(req.headers['x-request-time']);
      if (Number.isFinite(t) && t > 0) {
        const skew = Date.now() - t;
        if (Math.abs(skew) > REQUEST_SKEW_LIMIT_MS) req.requestTimeSkewMs = skew;
      }
    }
    req.auth = who;
    return true;
  }
}
