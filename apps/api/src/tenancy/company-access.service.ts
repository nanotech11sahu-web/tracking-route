import { Injectable } from '@nestjs/common';
import type { PoolConnection } from 'mysql2/promise';
import { DbService } from '../db/db.service';
import { AppError } from '../common/errors';

export type AccessKind = 'COMPLIMENTARY' | 'TRIAL' | 'PAID';
export type AccessState = 'OK' | 'EXPIRED' | 'SUSPENDED';

export interface CompanyAccess {
  id: number;
  name: string;
  /** Prefix employees type before their code, e.g. ABCD-E001. Null only for the company that existed before sign-up did. */
  loginCode: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  access: AccessKind;
  accessEndsAt: Date | null;
  seats: number | null;
  deleted: boolean;
}

/** Longest code the Android app's sign-in box accepts, prefix included. */
export const MAX_LOGIN_CODE = 20;
const CACHE_MS = 15000;

export function accessState(c: Pick<CompanyAccess, 'status' | 'access' | 'accessEndsAt' | 'deleted'>, now = Date.now()): AccessState {
  if (c.deleted || c.status !== 'ACTIVE') return 'SUSPENDED';
  if (c.access === 'COMPLIMENTARY') return 'OK';
  return c.accessEndsAt && c.accessEndsAt.getTime() > now ? 'OK' : 'EXPIRED';
}

export function blockedMessage(c: Pick<CompanyAccess, 'access'>, state: AccessState): string {
  if (state === 'SUSPENDED') return 'This company account is suspended. Contact PMC SMART TRACK support.';
  return c.access === 'TRIAL' ? 'Your free trial has ended. Buy a plan to continue.' : 'Your plan has expired. Renew it to continue.';
}

export const loginCodeFor = (loginCode: string | null, employeeCode: string) => (loginCode ? `${loginCode}-${employeeCode}` : employeeCode);

@Injectable()
export class CompanyAccessService {
  private readonly cache = new Map<number, { at: number; value: CompanyAccess | null }>();

  constructor(private readonly db: DbService) {}

  invalidate(companyId: number) {
    this.cache.delete(companyId);
  }

  async get(companyId: number): Promise<CompanyAccess | null> {
    const hit = this.cache.get(companyId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const r = await this.db.one<{ id: number; name: string; login_code: string | null; status: 'ACTIVE' | 'SUSPENDED'; access: AccessKind; access_ends_at: Date | null; seats: number | null; deleted_at: Date | null }>(
      'SELECT id, name, login_code, status, access, access_ends_at, seats, deleted_at FROM companies WHERE id = ?',
      [companyId],
    );
    const value: CompanyAccess | null = r
      ? { id: Number(r.id), name: r.name, loginCode: r.login_code, status: r.status, access: r.access, accessEndsAt: r.access_ends_at ? new Date(r.access_ends_at) : null, seats: r.seats === null ? null : Number(r.seats), deleted: !!r.deleted_at }
      : null;
    this.cache.set(companyId, { at: Date.now(), value });
    return value;
  }

  async allowed(companyId: number): Promise<boolean> {
    const c = await this.get(companyId);
    return !!c && accessState(c) === 'OK';
  }

  /**
   * Throws when the company may not use the product. Phones get a 503: the shipped Android app keeps its unsent points,
   * visits and photos and retries on a server error, but wipes them when told ACCOUNT_INACTIVE.
   */
  async assertAllowed(companyId: number, kind: 'USER' | 'EMPLOYEE'): Promise<void> {
    const c = await this.get(companyId);
    const state: AccessState = c ? accessState(c) : 'SUSPENDED';
    if (state === 'OK') return;
    const message = blockedMessage(c ?? { access: 'PAID' }, state);
    if (kind === 'EMPLOYEE') throw new AppError('COMPANY_PAUSED', message);
    throw new AppError('SUBSCRIPTION_EXPIRED', message);
  }

  /** Runs a write that takes up one seat. The company row stays locked until it commits, so parallel requests cannot pass the limit. */
  async withSeat<T>(companyId: number, write: (conn: PoolConnection) => Promise<T>): Promise<T> {
    return this.db.tx(async (conn) => {
      const [c] = await conn.query('SELECT seats FROM companies WHERE id = ? FOR UPDATE', [companyId]);
      const seats = (c as Array<{ seats: number | null }>)[0]?.seats ?? null;
      if (seats !== null) {
        const [u] = await conn.query("SELECT COUNT(*) AS n FROM employees WHERE company_id = ? AND deleted_at IS NULL AND status = 'ACTIVE'", [companyId]);
        if (Number((u as Array<{ n: number }>)[0].n) >= Number(seats)) throw new AppError('CONFLICT', `Your plan covers ${seats} active employees. Add users to your plan to add more.`);
      }
      return write(conn);
    });
  }

  /** Why this employee code cannot be used in this company, or null. Keeps every sign-in code pointing at one company only. */
  async employeeCodeProblem(companyId: number, code: string): Promise<string | null> {
    const c = await this.get(companyId);
    if (c?.loginCode) {
      const max = MAX_LOGIN_CODE - c.loginCode.length - 1;
      return code.length > max ? `Use at most ${max} characters` : null;
    }
    const dash = code.indexOf('-');
    if (dash <= 0) return null;
    const taken = await this.db.one('SELECT id FROM companies WHERE login_code = ?', [code.slice(0, dash)]);
    return taken ? `Codes cannot start with "${code.slice(0, dash + 1)}"` : null;
  }
}
