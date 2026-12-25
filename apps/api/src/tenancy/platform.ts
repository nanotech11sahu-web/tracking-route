import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { IsEmail, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import { passwordProblems } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError, notFound } from '../common/errors';
import { parseId } from '../common/ids';
import { iso } from '../common/time';
import { Meta, Platform, Public, ReqMeta } from '../auth/decorators';
import type { AuthedRequest } from '../auth/auth.types';
import { PASSWORD_HASHER, PasswordHasher } from '../auth/password.hasher';
import { TokensService } from '../auth/tokens.service';
import { AuditService } from '../audit/audit.service';
import { RateLimiter } from '../infra/rate-limiter.service';
import { ENV, Env } from '../config/env';
import { tiers } from './plans';
import { accessState, AccessKind, CompanyAccessService } from './company-access.service';

const COOKIE = 'ft_pa';
const PATH = '/api/v1/platform/auth';
const SESSION_DAYS = 7;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const DAY = 86400000;
const DUMMY_HASH = 'scrypt$16384$8$1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const cookie = (secure: boolean) => ({ httpOnly: true, secure, sameSite: 'strict' as const, path: PATH, maxAge: SESSION_DAYS * DAY });

class LoginDto {
  @IsEmail() @MaxLength(190) email: string;
  @IsString() @Length(1, 64) password: string;
}
class PasswordDto {
  @IsString() @Length(1, 64) currentPassword: string;
  @IsString() @Length(10, 64) newPassword: string;
}
class ActivateDto {
  @IsInt() @Min(0) @Max(36) months: number;
  @IsInt() @Min(1) @Max(100000) seats: number;
}
class TrialDto {
  @IsInt() @Min(1) @Max(90) days: number;
}
class PlanDto {
  @IsInt() @Min(1) id: number;
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100000) pricePerUser?: number;
}

interface CompanyRow {
  id: number;
  name: string;
  login_code: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  access: AccessKind;
  access_ends_at: Date | null;
  seats: number | null;
  contact_phone: string | null;
  created_at: Date;
  deleted_at: Date | null;
  employees: number;
  users: number;
  owner_name: string | null;
  owner_email: string | null;
}

/** Calendar months from a date, so "1 month" from 31 January ends at the end of February. */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly db: DbService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly companies: CompanyAccessService,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async session(adminId: number) {
    const refresh = randomBytes(32).toString('base64url');
    await this.db.exec('INSERT INTO platform_sessions (admin_id, token_hash, expires_at) VALUES (?,?,?)', [adminId, sha256(refresh), new Date(Date.now() + SESSION_DAYS * DAY)]);
    return { accessToken: await this.tokens.issuePlatform(adminId), refresh };
  }

  async login(dto: LoginDto, meta: ReqMeta) {
    const email = dto.email.trim().toLowerCase();
    await this.limiter.enforce('platform:ip:' + (meta.ip ?? '?'), this.env.LOGIN_LIMIT_PER_MIN, 60);
    const a = await this.db.one<{ id: number; password_hash: string; locked_until: Date | null }>('SELECT * FROM platform_admins WHERE email = ?', [email]);
    if (a?.locked_until && new Date(a.locked_until) > new Date()) throw new AppError('ACCOUNT_LOCKED', `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`);
    if (!(await this.hasher.verify(dto.password, a?.password_hash ?? DUMMY_HASH)) || !a) {
      if (a) {
        // Counted in the database so parallel guesses all count. locked_until is set first: MySQL applies these left to right.
        await this.db.exec(
          'UPDATE platform_admins SET locked_until = IF(failed_login_count + 1 >= ?, ?, locked_until), failed_login_count = IF(failed_login_count + 1 >= ?, 0, failed_login_count + 1) WHERE id = ?',
          [LOCK_AFTER, new Date(Date.now() + LOCK_MINUTES * 60000), LOCK_AFTER, a.id],
        );
      }
      await this.audit.record({ companyId: null, actorType: 'ANONYMOUS', actorId: null, action: 'platform.login_failed', entity: 'platform', ...meta });
      throw new AppError('INVALID_CREDENTIALS', 'Wrong email or password');
    }
    await this.db.exec('UPDATE platform_admins SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW(3) WHERE id = ?', [a.id]);
    await this.audit.record({ companyId: null, actorType: 'SYSTEM', actorId: null, action: 'platform.login', entity: 'platform', ...meta });
    return this.session(Number(a.id));
  }

  /** Each refresh token works once. */
  async refresh(token: string) {
    const s = await this.db.one<{ id: number; admin_id: number }>('SELECT id, admin_id FROM platform_sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > NOW(3)', [sha256(token)]);
    if (!s) throw new AppError('UNAUTHENTICATED', 'Please log in again');
    const r = await this.db.exec('UPDATE platform_sessions SET revoked_at = NOW(3) WHERE id = ? AND revoked_at IS NULL', [s.id]);
    if (r.affectedRows !== 1) throw new AppError('UNAUTHENTICATED', 'Please log in again');
    return this.session(Number(s.admin_id));
  }

  async logout(token: string) {
    await this.db.exec('UPDATE platform_sessions SET revoked_at = NOW(3) WHERE token_hash = ? AND revoked_at IS NULL', [sha256(token)]);
  }

  async changePassword(adminId: number, dto: PasswordDto) {
    const a = await this.db.one<{ password_hash: string; email: string }>('SELECT password_hash, email FROM platform_admins WHERE id = ?', [adminId]);
    if (!a || !(await this.hasher.verify(dto.currentPassword, a.password_hash))) throw new AppError('VALIDATION_FAILED', 'The current password is wrong', 400, [{ field: 'currentPassword', code: 'wrong', message: 'Wrong password' }]);
    const weak = passwordProblems(dto.newPassword, [a.email.split('@')[0]]);
    if (weak) throw new AppError('VALIDATION_FAILED', weak, 400, [{ field: 'newPassword', code: 'weak', message: weak }]);
    await this.db.exec('UPDATE platform_admins SET password_hash = ? WHERE id = ?', [await this.hasher.hash(dto.newPassword), adminId]);
    await this.db.exec('UPDATE platform_sessions SET revoked_at = NOW(3) WHERE admin_id = ? AND revoked_at IS NULL', [adminId]);
    return { changed: true };
  }

  private view(c: CompanyRow) {
    const state = accessState({ status: c.status, access: c.access, accessEndsAt: c.access_ends_at ? new Date(c.access_ends_at) : null, deleted: !!c.deleted_at });
    return {
      id: String(c.id), name: c.name, loginCode: c.login_code, status: c.status, access: c.access, state, accessEndsAt: c.access === 'COMPLIMENTARY' ? null : iso(c.access_ends_at),
      seats: c.seats === null ? null : Number(c.seats), activeEmployees: Number(c.employees), dashboardUsers: Number(c.users), ownerName: c.owner_name, ownerEmail: c.owner_email, phone: c.contact_phone, createdAt: iso(c.created_at),
    };
  }

  /** Company accounts with head counts only: the platform admin never sees a company's staff, visits or locations. */
  private readonly select = `SELECT c.*,
      (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND e.deleted_at IS NULL AND e.status = 'ACTIVE') AS employees,
      (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.deleted_at IS NULL) AS users,
      (SELECT u.name FROM users u WHERE u.company_id = c.id AND u.role = 'SUPER_ADMIN' AND u.deleted_at IS NULL ORDER BY u.id LIMIT 1) AS owner_name,
      (SELECT u.email FROM users u WHERE u.company_id = c.id AND u.role = 'SUPER_ADMIN' AND u.deleted_at IS NULL ORDER BY u.id LIMIT 1) AS owner_email
    FROM companies c WHERE c.deleted_at IS NULL`;

  async list() {
    return (await this.db.q<CompanyRow>(`${this.select} ORDER BY c.id DESC LIMIT 2000`)).map((c) => this.view(c));
  }

  private async one(id: number) {
    const c = await this.db.one<CompanyRow>(`${this.select} AND c.id = ?`, [id]);
    if (!c) throw notFound('Company');
    return c;
  }

  private async changed(id: number, action: string, before: CompanyRow, meta: ReqMeta) {
    this.companies.invalidate(id);
    const after = this.view(await this.one(id));
    await this.audit.record({ companyId: id, actorType: 'SYSTEM', actorId: null, action, entity: 'company', entityId: id, before: this.view(before), after, ...meta });
    return after;
  }

  /** Records a payment taken outside the app: the plan runs for this many months after whatever paid time is left. */
  async activate(id: number, dto: ActivateDto, meta: ReqMeta) {
    const before = await this.one(id);
    // Giving a free company an end date would block it when the date passes, with no way back.
    if (before.access === 'COMPLIMENTARY') throw new AppError('CONFLICT', 'This company has free access with no end date');
    const paidNow = before.access === 'PAID' && !!before.access_ends_at && new Date(before.access_ends_at).getTime() > Date.now();
    if (dto.months === 0 && !paidNow) throw new AppError('VALIDATION_FAILED', 'Choose at least 1 month', 400, [{ field: 'months', code: 'range', message: 'At least 1' }]);
    if (Number(before.employees) > dto.seats) throw new AppError('VALIDATION_FAILED', `This company has ${before.employees} active employees. Choose at least that many users.`, 400, [{ field: 'seats', code: 'range', message: 'Fewer than active employees' }]);
    const left = before.access === 'PAID' && before.access_ends_at && new Date(before.access_ends_at).getTime() > Date.now() ? new Date(before.access_ends_at) : new Date();
    await this.db.exec("UPDATE companies SET access = 'PAID', access_ends_at = ?, seats = ? WHERE id = ?", [addMonths(left, dto.months), dto.seats, id]);
    return this.changed(id, 'platform.activate', before, meta);
  }

  async extendTrial(id: number, days: number, meta: ReqMeta) {
    const before = await this.one(id);
    if (before.access !== 'TRIAL') throw new AppError('CONFLICT', 'Only a company on trial can have its trial extended');
    const from = Math.max(Date.now(), before.access_ends_at ? new Date(before.access_ends_at).getTime() : 0);
    await this.db.exec('UPDATE companies SET access_ends_at = ? WHERE id = ?', [new Date(from + days * DAY), id]);
    return this.changed(id, 'platform.extend_trial', before, meta);
  }

  async setStatus(id: number, status: 'ACTIVE' | 'SUSPENDED', meta: ReqMeta) {
    const before = await this.one(id);
    await this.db.exec('UPDATE companies SET status = ? WHERE id = ?', [status, id]);
    return this.changed(id, status === 'ACTIVE' ? 'platform.resume' : 'platform.suspend', before, meta);
  }

  async enquiries() {
    const rows = await this.db.q<{ id: number; name: string; phone: string; email: string | null; company_name: string | null; message: string | null; created_at: Date }>('SELECT id, name, phone, email, company_name, message, created_at FROM enquiries ORDER BY id DESC LIMIT 500');
    return rows.map((r) => ({ id: String(r.id), name: r.name, phone: r.phone, email: r.email, companyName: r.company_name, message: r.message, createdAt: iso(r.created_at) }));
  }

  async plan() {
    return { tiers: await tiers(this.db) };
  }

  async updatePlan(dto: PlanDto, meta: ReqMeta) {
    const before = (await tiers(this.db)).find((t) => Number(t.id) === dto.id);
    if (!before) throw notFound('Plan');
    const after = { name: dto.name?.trim() ?? before.name, pricePerUser: dto.pricePerUser ?? before.pricePerUser };
    await this.db.exec('UPDATE plans SET name = ?, price_inr = ? WHERE id = ?', [after.name, after.pricePerUser, dto.id]);
    await this.audit.record({ companyId: null, actorType: 'SYSTEM', actorId: null, action: 'platform.plan_update', entity: 'plan', entityId: dto.id, before, after, ...meta });
    return this.plan();
  }
}

@Controller('platform/auth')
export class PlatformAuthController {
  constructor(private readonly platform: PlatformService) {}

  private send(s: { accessToken: string; refresh: string }, req: Request, res: Response) {
    res.cookie(COOKIE, s.refresh, cookie(req.secure));
    return { accessToken: s.accessToken };
  }

  @Public() @Post('login') @HttpCode(200)
  async login(@Body() dto: LoginDto, @Meta() meta: ReqMeta, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.send(await this.platform.login(dto, meta), req, res);
  }

  @Public() @Post('refresh') @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies as Record<string, string> | undefined)?.[COOKIE];
    if (!token) throw new AppError('UNAUTHENTICATED', 'Please log in');
    return this.send(await this.platform.refresh(token), req, res);
  }

  @Public() @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies as Record<string, string> | undefined)?.[COOKIE];
    if (token) await this.platform.logout(token);
    res.clearCookie(COOKIE, { path: PATH });
    return { loggedOut: true };
  }
}

@Platform()
@Controller('platform')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('companies')
  list() {
    return this.platform.list();
  }

  @Post('companies/:id/activate') @HttpCode(200)
  activate(@Param('id') id: string, @Body() dto: ActivateDto, @Meta() meta: ReqMeta) {
    return this.platform.activate(parseId(id), dto, meta);
  }

  @Post('companies/:id/extend-trial') @HttpCode(200)
  extendTrial(@Param('id') id: string, @Body() dto: TrialDto, @Meta() meta: ReqMeta) {
    return this.platform.extendTrial(parseId(id), dto.days, meta);
  }

  @Post('companies/:id/suspend') @HttpCode(200)
  suspend(@Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.platform.setStatus(parseId(id), 'SUSPENDED', meta);
  }

  @Post('companies/:id/resume') @HttpCode(200)
  resume(@Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.platform.setStatus(parseId(id), 'ACTIVE', meta);
  }

  @Get('enquiries')
  enquiries() {
    return this.platform.enquiries();
  }

  @Get('plan')
  plan() {
    return this.platform.plan();
  }

  @Patch('plan')
  updatePlan(@Body() dto: PlanDto, @Meta() meta: ReqMeta) {
    return this.platform.updatePlan(dto, meta);
  }

  @Post('password') @HttpCode(200)
  password(@Req() req: AuthedRequest, @Body() dto: PasswordDto) {
    return this.platform.changePassword(req.platformAdminId as number, dto);
  }
}

@Module({ controllers: [PlatformAuthController, PlatformController], providers: [PlatformService] })
export class PlatformModule {}
