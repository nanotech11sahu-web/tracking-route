import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, Post, Req, Res } from '@nestjs/common';
import { Equals, IsEmail, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { randomInt } from 'crypto';
import type { Request, Response } from 'express';
import { DEFAULT_SETTINGS, passwordProblems, PATTERNS } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError, isDupError } from '../common/errors';
import { iso } from '../common/time';
import { AllowExpired, Auth, Dashboard, Meta, Public, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { PASSWORD_HASHER, PasswordHasher } from '../auth/password.hasher';
import { TokensService } from '../auth/tokens.service';
import { COOKIE, cookieOpts } from '../auth/auth.controller';
import { AuditService } from '../audit/audit.service';
import { RateLimiter } from '../infra/rate-limiter.service';
import { ENV, Env } from '../config/env';
import { tierFor, tiers } from './plans';
import { accessState, CompanyAccessService } from './company-access.service';

export const TRIAL_DAYS = 3;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** Stored with every enquiry, so there is a record of exactly what was agreed to. */
export const CONSENT_TEXT = 'I Consent to receiving RCS, WhatsApp, Email or SMS from PMC SMART TRACK (Perfect Media Communication) & I have reviewed and agree to Terms & Condition and Privacy Policy.';

class EnquiryDto {
  @Matches(PATTERNS.name, { message: "Your name must be 2-80 letters, spaces, . ' -" }) name: string;
  @Matches(PATTERNS.phone, { message: 'phone must be a 10-digit Indian mobile number' }) phone: string;
  @IsOptional() @IsEmail() @MaxLength(190) email?: string;
  @IsOptional() @IsString() @MaxLength(120) companyName?: string;
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
  @Equals(true, { message: 'Tick the consent box to send your enquiry' }) consent: boolean;
}

class SignupDto {
  @IsString() @Length(2, 120) companyName: string;
  @Matches(PATTERNS.name, { message: "Your name must be 2-80 letters, spaces, . ' -" }) name: string;
  @IsEmail() @MaxLength(190) email: string;
  @Matches(PATTERNS.phone, { message: 'phone must be a 10-digit Indian mobile number' }) phone: string;
  @IsString() @Length(8, 64) password: string;
}

@Injectable()
export class SignupService {
  constructor(
    private readonly db: DbService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** A 4-letter prefix no other company has, and that no existing plain employee code starts with. */
  private async freeLoginCode(): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
      const taken = await this.db.one('SELECT id FROM companies WHERE login_code = ? UNION ALL SELECT id FROM employees WHERE employee_code LIKE ? LIMIT 1', [code, code + '-%']);
      if (!taken) return code;
    }
    throw new AppError('INTERNAL', 'Could not create the account. Please try again.');
  }

  async signup(dto: SignupDto, meta: ReqMeta) {
    await this.limiter.enforce('signup:ip:' + (meta.ip ?? '?'), this.env.SIGNUP_LIMIT_PER_HOUR, 3600);
    const email = dto.email.trim().toLowerCase();
    const company = dto.companyName.replace(/[<>]/g, '').trim();
    const name = dto.name.trim();
    if (company.length < 2) throw new AppError('VALIDATION_FAILED', 'Enter your company name', 400, [{ field: 'companyName', code: 'required', message: 'Enter your company name' }]);
    const weak = passwordProblems(dto.password, [email.split('@')[0], dto.phone]);
    if (weak) throw new AppError('VALIDATION_FAILED', weak, 400, [{ field: 'password', code: 'weak', message: weak }]);
    const duplicate = () => new AppError('DUPLICATE', 'An account with this email already exists. Sign in instead.', 409, [{ field: 'email', code: 'duplicate', message: 'Already in use' }]);
    if (await this.db.one('SELECT id FROM users WHERE email = ?', [email])) throw duplicate();

    // One free trial per mobile number.
    const used = 'This mobile number already has an account. Sign in, or contact us.';
    const phoneUsed = () => new AppError('DUPLICATE', used, 409, [{ field: 'phone', code: 'duplicate', message: used }]);
    if (await this.db.one('SELECT id FROM companies WHERE contact_phone = ?', [dto.phone])) throw phoneUsed();
    const hash = await this.hasher.hash(dto.password);
    const loginCode = await this.freeLoginCode();
    const ends = new Date(Date.now() + TRIAL_DAYS * 86400000);
    let companyId = 0;
    let userId = 0;
    try {
      await this.db.tx(async (conn) => {
        const [c] = await conn.query("INSERT INTO companies (name, login_code, access, access_ends_at, contact_phone) VALUES (?,?,'TRIAL',?,?)", [company, loginCode, ends, dto.phone]);
        companyId = (c as { insertId: number }).insertId;
        for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
          await conn.query('INSERT INTO settings (company_id, `key`, value) VALUES (?, ?, ?)', [companyId, key, JSON.stringify(value)]);
        }
        const [u] = await conn.query("INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?,?,?,?,'SUPER_ADMIN')", [companyId, name, email, hash]);
        userId = (u as { insertId: number }).insertId;
      });
    } catch (e) {
      if (isDupError(e) && String((e as Error).message).includes('uq_users_email')) throw duplicate();
      if (isDupError(e) && String((e as Error).message).includes('uq_company_phone')) throw phoneUsed();
      throw e;
    }
    await this.audit.record({ companyId, actorType: 'USER', actorId: userId, action: 'company.signup', entity: 'company', entityId: companyId, after: { company, loginCode, trialEndsAt: ends.toISOString() }, ...meta });
    const tokens = await this.tokens.issue({ kind: 'USER', id: userId, companyId, role: 'SUPER_ADMIN', name });
    return { tokens, user: { id: String(userId), name, email, role: 'SUPER_ADMIN' as const, companyId: String(companyId) } };
  }
}

@Controller('public')
export class PublicController {
  constructor(private readonly signups: SignupService, private readonly db: DbService, private readonly limiter: RateLimiter) {}

  @Public() @Post('enquiry') @HttpCode(200)
  async enquiry(@Body() dto: EnquiryDto, @Meta() meta: ReqMeta) {
    await this.limiter.enforce('enquiry:ip:' + (meta.ip ?? '?'), 10, 3600);
    await this.db.exec('INSERT INTO enquiries (name, phone, email, company_name, message, consent_text, ip) VALUES (?,?,?,?,?,?,?)', [dto.name.trim(), dto.phone, dto.email?.trim() || null, dto.companyName?.trim() || null, dto.message?.trim() || null, CONSENT_TEXT, meta.ip ?? null]);
    return { received: true };
  }

  @Public() @Post('signup') @HttpCode(200)
  async signup(@Body() dto: SignupDto, @Meta() meta: ReqMeta, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.signups.signup(dto, meta);
    res.cookie(COOKIE, r.tokens.refreshToken, cookieOpts(req.secure));
    return { accessToken: r.tokens.accessToken, expiresIn: r.tokens.accessExpiresIn, tokenType: 'Bearer', user: r.user };
  }

  @Public() @Get('plan')
  async plan() {
    return { trialDays: TRIAL_DAYS, tiers: await tiers(this.db) };
  }
}

@Controller('admin/account')
export class AccountController {
  constructor(private readonly db: DbService, private readonly companies: CompanyAccessService) {}

  /** The signed-in company's own plan. Reachable after expiry so the dashboard can explain what happened. */
  @Dashboard() @AllowExpired() @Get()
  async account(@Auth() who: AdminPrincipal) {
    this.companies.invalidate(who.companyId);
    const c = await this.companies.get(who.companyId);
    if (!c) throw new AppError('NOT_FOUND', 'Company not found');
    const used = await this.db.one<{ n: number }>("SELECT COUNT(*) AS n FROM employees WHERE company_id = ? AND deleted_at IS NULL AND status = 'ACTIVE'", [who.companyId]);
    // Priced on the users paid for, or on the team as it stands during the trial.
    const plan = tierFor(await tiers(this.db), c.seats ?? Number(used?.n ?? 0));
    const state = accessState(c);
    return {
      companyName: c.name, loginCode: c.loginCode, access: c.access, state, accessEndsAt: c.access === 'COMPLIMENTARY' ? null : iso(c.accessEndsAt),
      daysLeft: c.access === 'COMPLIMENTARY' || !c.accessEndsAt ? null : Math.max(0, Math.ceil((c.accessEndsAt.getTime() - Date.now()) / 86400000)),
      planName: plan?.name ?? null, pricePerUser: plan?.pricePerUser ?? null, seats: c.seats, activeEmployees: Number(used?.n ?? 0),
    };
  }
}

@Module({ controllers: [PublicController, AccountController], providers: [SignupService] })
export class SignupModule {}
