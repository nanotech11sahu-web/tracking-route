import type { Request } from 'express';
import type { Role, UserRole } from '@fieldtrack/shared';

export interface AuthPrincipal {
  kind: 'USER' | 'EMPLOYEE';
  id: number;
  companyId: number;
  role: Role;
  name: string;
  deviceId?: string;
}

export interface AdminPrincipal extends AuthPrincipal {
  kind: 'USER';
  role: UserRole;
}

export interface EmployeePrincipal extends AuthPrincipal {
  kind: 'EMPLOYEE';
  role: 'EMPLOYEE';
  deviceId: string;
}

export interface AuthedRequest extends Request {
  auth?: AuthPrincipal;
  requestTimeSkewMs?: number;
  platformAdminId?: number;
}

export interface JwtClaims {
  sub: string;
  cid: string;
  role: Role;
  name: string;
  did?: string;
  aud?: string;
}

export const AUD_DASHBOARD = 'fieldtrack-dashboard';
export const AUD_MOBILE = 'fieldtrack-mobile';
export const AUD_PLATFORM = 'fieldtrack-platform';
