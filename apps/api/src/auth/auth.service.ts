import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';
import { AppError } from '../common/errors';
import { AuditService } from '../audit/audit.service';
import { AlertsService } from '../alerts/alerts.service';
import { SettingsService } from '../settings/settings.service';
import { RateLimiter } from '../infra/rate-limiter.service';
import type { ReqMeta } from './decorators';
import { AdminLoginDto, DeviceStateDto, EmployeeLoginDto } from './auth.dto';
import { PASSWORD_HASHER, PasswordHasher } from './password.hasher';
import { IssuedTokens, TokensService } from './tokens.service';
import { DeviceBindingService } from './device-binding.service';
import { verifyTotp } from './totp';
import { CompanyAccessService, loginCodeFor } from '../tenancy/company-access.service';
import type { UserRole } from '@fieldtrack/shared';

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = 'scrypt$16384$8$1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';

interface EmployeeRow {
  id: number;
  company_id: number;
  employee_code: string;
  name: string;
  phone: string;
  password_hash: string;
  status: string;
  failed_login_count: number;
  locked_until: Date | null;
  team: string | null;
  shift_start: string | null;
  shift_end: string | null;
}

interface UserRow {
  id: number;
  company_id: number;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  status: string;
  failed_login_count: number;
  locked_until: Date | null;
  mfa_secret: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DbService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly alerts: AlertsService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimiter,
    private readonly bindings: DeviceBindingService,
    private readonly companies: CompanyAccessService,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Which company a typed sign-in code belongs to. "ABCD-E001" is employee E001 of the company with login code ABCD.
   * A code without such a prefix belongs to the one company that has no login code (the one set up before sign-up existed).
   */
  private async resolveCode(typed: string): Promise<{ companyId: number; code: string } | null> {
    const dash = typed.indexOf('-');
    if (dash > 0) {
      const c = await this.db.one<{ id: number }>('SELECT id FROM companies WHERE login_code = ?', [typed.slice(0, dash)]);
      if (c) return { companyId: Number(c.id), code: typed.slice(dash + 1) };
    }
    const first = await this.db.one<{ id: number }>('SELECT id FROM companies WHERE login_code IS NULL AND deleted_at IS NULL ORDER BY id LIMIT 1');
    return first ? { companyId: Number(first.id), code: typed } : null;
  }

  async employeeLogin(dto: EmployeeLoginDto, meta: ReqMeta) {
    const code = dto.employeeCode.toUpperCase();
    await this.limiter.enforce('login:ip:' + (meta.ip ?? '?'), this.env.LOGIN_LIMIT_PER_MIN, 60);
    await this.limiter.enforce('login:emp:' + code, this.env.LOGIN_LIMIT_PER_MIN, 60);
    const target = await this.resolveCode(code);
    const e = target ? await this.db.one<EmployeeRow>('SELECT * FROM employees WHERE company_id = ? AND employee_code = ? AND deleted_at IS NULL', [target.companyId, target.code]) : null;
    const companyId = target?.companyId ?? null;
    if (!e || companyId === null) {
      await this.hasher.verify(dto.password, DUMMY_HASH);
      // A code shaped like "ABCD-E001" that matched nobody may be another company's mistyped prefix, so no company gets to see it.
      const strayPrefix = /^[A-Z]{4}-/.test(code) && target?.code === code;
      await this.audit.record({ companyId: strayPrefix ? null : companyId, actorType: 'ANONYMOUS', actorId: null, action: 'auth.employee_login_failed', entity: 'employee', entityId: code, ...meta });
      throw new AppError('INVALID_CREDENTIALS', 'Wrong employee code or password');
    }
    if (e.locked_until && new Date(e.locked_until) > new Date()) throw new AppError('ACCOUNT_LOCKED', `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`);
    if (!(await this.hasher.verify(dto.password, e.password_hash))) {
      await this.recordFailure('employees', e.id);
      await this.audit.record({ companyId, actorType: 'EMPLOYEE', actorId: e.id, action: 'auth.employee_login_failed', entity: 'employee', entityId: e.id, ...meta });
      throw new AppError('INVALID_CREDENTIALS', 'Wrong employee code or password');
    }
    if (e.status !== 'ACTIVE') throw new AppError('ACCOUNT_INACTIVE', 'Your account is not active. Contact your admin.');
    await this.companies.assertAllowed(companyId, 'EMPLOYEE');

    const d = dto.device;
    const active = await this.db.one<{ id: number; device_id: string; install_id: string | null }>('SELECT id, device_id, install_id FROM devices WHERE employee_id = ? AND is_active = 1', [e.id]);
    if (active && active.device_id !== d.deviceId) {
      await this.alerts.raise({
        companyId, employeeId: e.id, type: 'DEVICE_CHANGE_ATTEMPT', severity: 'WARNING',
        message: `Login attempt from another phone (${[d.manufacturer, d.model].filter(Boolean).join(' ') || d.deviceId})`,
        dedupeKey: `DEVICE_CHANGE:${e.id}:${d.deviceId}`.slice(0, 120), data: { deviceId: d.deviceId, model: d.model ?? null },
      });
      await this.audit.record({ companyId, actorType: 'EMPLOYEE', actorId: e.id, action: 'auth.device_change_attempt', entity: 'device', entityId: d.deviceId, ...meta });
      throw new AppError('DEVICE_NOT_BOUND', 'This account is linked to another phone. Ask your admin to reset the device.');
    }
    const state = dto.deviceState ? JSON.stringify(dto.deviceState) : null;
    if (!active) {
      await this.db.exec(
        'INSERT INTO devices (company_id, employee_id, device_id, install_id, manufacturer, model, os_version, app_version, fcm_token, bound_at, last_seen_at, last_state) VALUES (?,?,?,?,?,?,?,?,?,NOW(3),NOW(3),?)',
        [companyId, e.id, d.deviceId, d.installId ?? null, d.manufacturer ?? null, d.model ?? null, d.osVersion ?? null, d.appVersion ?? null, d.fcmToken ?? null, state],
      );
      await this.audit.record({ companyId, actorType: 'EMPLOYEE', actorId: e.id, action: 'device.bound', entity: 'device', entityId: d.deviceId, after: d, ...meta });
    } else {
      await this.db.exec(
        'UPDATE devices SET install_id = COALESCE(?, install_id), manufacturer = COALESCE(?, manufacturer), model = COALESCE(?, model), os_version = COALESCE(?, os_version), app_version = COALESCE(?, app_version), fcm_token = COALESCE(?, fcm_token), last_seen_at = NOW(3), last_state = COALESCE(?, last_state) WHERE id = ?',
        [d.installId ?? null, d.manufacturer ?? null, d.model ?? null, d.osVersion ?? null, d.appVersion ?? null, d.fcmToken ?? null, state, active.id],
      );
    }
    this.bindings.invalidate(e.id);
    await this.flagRiskyDevice(companyId, e.id, dto.deviceState);
    await this.db.exec('UPDATE employees SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW(3) WHERE id = ?', [e.id]);
    await this.audit.record({ companyId, actorType: 'EMPLOYEE', actorId: e.id, action: 'auth.employee_login', entity: 'employee', entityId: e.id, ...meta });
    const tokens = await this.tokens.issue({ kind: 'EMPLOYEE', id: e.id, companyId, role: 'EMPLOYEE', name: e.name, deviceId: d.deviceId });
    return {
      ...this.tokenView(tokens),
      employee: { id: String(e.id), employeeCode: loginCodeFor((await this.companies.get(companyId))?.loginCode ?? null, e.employee_code), name: e.name, team: e.team, shiftStart: e.shift_start, shiftEnd: e.shift_end },
      config: await this.settings.mobileConfig(companyId),
    };
  }

  async flagRiskyDevice(companyId: number, employeeId: number, s?: DeviceStateDto) {
    if (!s) return;
    const reasons = [s.isRooted && 'rooted', s.isEmulator && 'emulator', s.devOptionsEnabled && 'developer options', s.signatureMismatch && 'signature mismatch'].filter(Boolean) as string[];
    if (!reasons.length) return;
    await this.alerts.raise({
      companyId, employeeId, type: 'RISKY_DEVICE', severity: 'WARNING', message: 'Risky phone: ' + reasons.join(', '),
      dedupeKey: `RISKY_DEVICE:${employeeId}:${reasons.join(',')}`.slice(0, 120), data: { reasons },
    });
  }

  async adminLogin(dto: AdminLoginDto, meta: ReqMeta) {
    const email = dto.email.trim().toLowerCase();
    await this.limiter.enforce('login:ip:' + (meta.ip ?? '?'), this.env.LOGIN_LIMIT_PER_MIN, 60);
    await this.limiter.enforce('login:user:' + email, this.env.LOGIN_LIMIT_PER_MIN, 60);
    const u = await this.db.one<UserRow>('SELECT u.* FROM users u JOIN companies c ON c.id = u.company_id WHERE u.email = ? AND u.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY u.id LIMIT 1', [email]);
    if (!u) {
      await this.hasher.verify(dto.password, DUMMY_HASH);
      await this.audit.record({ companyId: null, actorType: 'ANONYMOUS', actorId: null, action: 'auth.admin_login_failed', entity: 'user', entityId: email.slice(0, 40), ...meta });
      throw new AppError('INVALID_CREDENTIALS', 'Wrong email or password');
    }
    if (u.locked_until && new Date(u.locked_until) > new Date()) throw new AppError('ACCOUNT_LOCKED', `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`);
    if (!(await this.hasher.verify(dto.password, u.password_hash))) {
      await this.recordFailure('users', u.id);
      await this.audit.record({ companyId: u.company_id, actorType: 'USER', actorId: u.id, action: 'auth.admin_login_failed', entity: 'user', entityId: u.id, ...meta });
      throw new AppError('INVALID_CREDENTIALS', 'Wrong email or password');
    }
    if (u.status !== 'ACTIVE') throw new AppError('ACCOUNT_INACTIVE', 'This account is disabled');
    if (u.mfa_secret) {
      if (!dto.totp) throw new AppError('VALIDATION_FAILED', 'Enter the 6-digit code from your authenticator app', 400, [{ field: 'totp', code: 'required', message: 'TOTP code required' }]);
      if (!verifyTotp(u.mfa_secret, dto.totp)) {
        await this.recordFailure('users', u.id);
        throw new AppError('INVALID_CREDENTIALS', 'Wrong authenticator code');
      }
    }
    await this.db.exec('UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW(3) WHERE id = ?', [u.id]);
    await this.audit.record({ companyId: u.company_id, actorType: 'USER', actorId: u.id, action: 'auth.admin_login', entity: 'user', entityId: u.id, ...meta });
    const tokens = await this.tokens.issue({ kind: 'USER', id: u.id, companyId: u.company_id, role: u.role, name: u.name });
    return { tokens, user: { id: String(u.id), name: u.name, email: u.email, role: u.role, companyId: String(u.company_id) } };
  }

  /** Counted inside the database, so guesses sent at the same moment cannot slip past the lock. */
  private async recordFailure(table: 'employees' | 'users', id: number) {
    // locked_until is set first: MySQL hands later assignments the already-updated count.
    await this.db.exec(`UPDATE ${table} SET locked_until = IF(failed_login_count + 1 >= ?, ?, locked_until), failed_login_count = IF(failed_login_count + 1 >= ?, 0, failed_login_count + 1) WHERE id = ?`, [LOCK_AFTER, new Date(Date.now() + LOCK_MINUTES * 60000), LOCK_AFTER, id]);
  }

  async refresh(refreshToken: string, deviceId?: string) {
    const row = await this.tokens.consumeRefresh(refreshToken, deviceId, async (r) => {
      if (r.subject_type === 'EMPLOYEE') await this.companies.assertAllowed(Number(r.company_id), 'EMPLOYEE');
    });
    let issued: IssuedTokens;
    if (row.subject_type === 'EMPLOYEE') {
      const e = await this.db.one<{ id: number; name: string; status: string }>('SELECT id, name, status FROM employees WHERE id = ? AND deleted_at IS NULL', [row.subject_id]);
      const b = await this.bindings.binding(row.subject_id);
      if (!e || e.status !== 'ACTIVE') throw new AppError('ACCOUNT_INACTIVE', 'Your account is not active');
      if (!row.device_id || b.deviceId !== row.device_id) throw new AppError('DEVICE_NOT_BOUND', 'This account is linked to another phone');
      issued = await this.tokens.issue({ kind: 'EMPLOYEE', id: e.id, companyId: row.company_id, role: 'EMPLOYEE', name: e.name, deviceId: row.device_id }, row.family_id);
    } else {
      const u = await this.db.one<{ id: number; name: string; role: UserRole; status: string }>('SELECT id, name, role, status FROM users WHERE id = ? AND deleted_at IS NULL', [row.subject_id]);
      if (!u || u.status !== 'ACTIVE') throw new AppError('ACCOUNT_INACTIVE', 'This account is disabled');
      issued = await this.tokens.issue({ kind: 'USER', id: u.id, companyId: row.company_id, role: u.role, name: u.name }, row.family_id);
    }
    await this.tokens.linkReplacement(row.id, issued.refreshToken);
    return { kind: row.subject_type, tokens: issued };
  }

  tokenView(t: IssuedTokens) {
    return { accessToken: t.accessToken, refreshToken: t.refreshToken, expiresIn: t.accessExpiresIn, tokenType: 'Bearer' };
  }
}
