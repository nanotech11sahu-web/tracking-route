import { Inject, Injectable } from '@nestjs/common';
import { passwordProblems, PATTERNS, shiftProblems } from '@fieldtrack/shared';
import { DbService, Param } from '../db/db.service';
import { AppError, isDupError, notFound } from '../common/errors';
import { decodeCursor, encodeCursor, pageNo, sid } from '../common/ids';
import { iso } from '../common/time';
import { scopeClause } from '../common/scope';
import { AuditService } from '../audit/audit.service';
import type { ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { PASSWORD_HASHER, PasswordHasher } from '../auth/password.hasher';
import { TokensService } from '../auth/tokens.service';
import { DeviceBindingService } from '../auth/device-binding.service';
import { DirectoryService } from '../live/directory.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CompanyAccessService } from '../tenancy/company-access.service';
import { CreateEmployeeDto, EmployeeListQuery, UpdateEmployeeDto } from './employees.dto';

interface EmployeeRow {
  id: number;
  company_id: number;
  employee_code: string;
  name: string;
  phone: string;
  email: string | null;
  manager_id: number | null;
  manager_name?: string | null;
  team: string | null;
  photo_id: string | null;
  shift_start: string | null;
  shift_end: string | null;
  work_days: string;
  status: string;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
  device_id?: string | null;
  device_model?: string | null;
  device_manufacturer?: string | null;
  device_app_version?: string | null;
  device_last_seen_at?: Date | null;
  device_bound_at?: Date | null;
}

const SORTS: Record<string, string> = { name: 'e.name', employeeCode: 'e.employee_code', createdAt: 'e.id', lastLoginAt: 'e.last_login_at' };

@Injectable()
export class EmployeesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly tokens: TokensService,
    private readonly bindings: DeviceBindingService,
    private readonly dir: DirectoryService,
    private readonly push: NotificationsService,
    private readonly companies: CompanyAccessService,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  view(e: EmployeeRow) {
    return {
      id: String(e.id),
      employeeCode: e.employee_code,
      name: e.name,
      phone: e.phone,
      email: e.email,
      managerId: sid(e.manager_id),
      managerName: e.manager_name ?? null,
      team: e.team,
      photoId: e.photo_id,
      shiftStart: e.shift_start,
      shiftEnd: e.shift_end,
      workDays: e.work_days,
      status: e.status,
      lastLoginAt: iso(e.last_login_at),
      createdAt: iso(e.created_at),
      updatedAt: iso(e.updated_at),
      device: e.device_id
        ? { deviceId: e.device_id, manufacturer: e.device_manufacturer ?? null, model: e.device_model ?? null, appVersion: e.device_app_version ?? null, boundAt: iso(e.device_bound_at), lastSeenAt: iso(e.device_last_seen_at) }
        : null,
    };
  }

  private readonly select = `SELECT e.*, m.name AS manager_name, d.device_id, d.model AS device_model, d.manufacturer AS device_manufacturer, d.app_version AS device_app_version,
      d.last_seen_at AS device_last_seen_at, d.bound_at AS device_bound_at
    FROM employees e LEFT JOIN users m ON m.id = e.manager_id LEFT JOIN devices d ON d.employee_id = e.id AND d.is_active = 1`;

  async list(who: AdminPrincipal, q: EmployeeListQuery, limit: number) {
    const scope = scopeClause(who, 'e');
    const where = ['e.company_id = ?', 'e.deleted_at IS NULL', scope.sql];
    const params: Param[] = [who.companyId, ...scope.params];
    if (q.search) {
      where.push('(e.name LIKE ? OR e.employee_code LIKE ? OR e.phone LIKE ?)');
      const like = '%' + q.search.replace(/[%_\\]/g, '\\$&') + '%';
      params.push(like, like, like);
    }
    if (q.team) (where.push('e.team = ?'), params.push(q.team));
    if (q.managerId) (where.push('e.manager_id = ?'), params.push(Number(q.managerId)));
    if (q.status) (where.push('e.status = ?'), params.push(q.status));
    if (q.deviceBound) where.push(q.deviceBound === 'true' ? 'd.id IS NOT NULL' : 'd.id IS NULL');
    const sort = SORTS[q.sort ?? 'name'];
    const dir = q.order === 'desc' ? 'DESC' : 'ASC';
    const pg = pageNo(q.page);
    const offset = pg ? (pg - 1) * limit : decodeCursor(q.cursor) ?? 0;
    const rows = await this.db.q<EmployeeRow>(`${this.select} WHERE ${where.join(' AND ')} ORDER BY ${sort} ${dir}, e.id ${dir} LIMIT ? OFFSET ?`, [...params, limit + 1, offset]);
    const [{ total }] = await this.db.q<{ total: number }>(`SELECT COUNT(*) AS total FROM employees e LEFT JOIN devices d ON d.employee_id = e.id AND d.is_active = 1 WHERE ${where.join(' AND ')}`, params);
    return { items: rows.slice(0, limit).map((r) => this.view(r)), nextCursor: rows.length > limit ? encodeCursor(offset + limit) : null, total: Number(total) };
  }

  async getRow(who: AdminPrincipal, id: number): Promise<EmployeeRow> {
    const scope = scopeClause(who, 'e');
    const row = await this.db.one<EmployeeRow>(`${this.select} WHERE e.id = ? AND e.company_id = ? AND e.deleted_at IS NULL AND ${scope.sql}`, [id, who.companyId, ...scope.params]);
    if (!row) throw notFound('Employee');
    return row;
  }

  async get(who: AdminPrincipal, id: number) {
    return this.view(await this.getRow(who, id));
  }

  private async checkManager(companyId: number, managerId: string | null | undefined) {
    if (!managerId) return null;
    const m = await this.db.one<{ id: number }>("SELECT id FROM users WHERE id = ? AND company_id = ? AND deleted_at IS NULL AND role IN ('MANAGER','ADMIN','SUPER_ADMIN')", [Number(managerId), companyId]);
    if (!m) throw new AppError('VALIDATION_FAILED', 'Manager not found', 400, [{ field: 'managerId', code: 'not_found', message: 'Manager not found' }]);
    return Number(m.id);
  }

  async create(who: AdminPrincipal, dto: CreateEmployeeDto, meta: ReqMeta) {
    const pw = passwordProblems(dto.password, [dto.employeeCode, dto.phone]);
    if (pw) throw new AppError('VALIDATION_FAILED', pw, 400, [{ field: 'password', code: 'weak', message: pw }]);
    const shift = shiftProblems(dto.shiftStart ?? '09:30', dto.shiftEnd ?? '18:30');
    if (shift) throw new AppError('VALIDATION_FAILED', shift, 400, [{ field: 'shiftEnd', code: 'range', message: shift }]);
    const managerId = await this.checkManager(who.companyId, dto.managerId);
    const codeProblem = await this.companies.employeeCodeProblem(who.companyId, dto.employeeCode);
    if (codeProblem) throw new AppError('VALIDATION_FAILED', codeProblem, 400, [{ field: 'employeeCode', code: 'format', message: codeProblem }]);
    const hash = await this.hasher.hash(dto.password);
    try {
      const r = await this.companies.withSeat(who.companyId, async (conn) => {
        const [res] = await conn.query(
          'INSERT INTO employees (company_id, employee_code, name, phone, email, password_hash, manager_id, team, shift_start, shift_end, work_days) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [who.companyId, dto.employeeCode, dto.name.trim(), dto.phone, dto.email?.toLowerCase() ?? null, hash, managerId, dto.team ?? null, dto.shiftStart ?? null, dto.shiftEnd ?? null, dto.workDays ?? '1,2,3,4,5,6'],
        );
        return res as { insertId: number };
      });
      const created = await this.get({ ...who, role: 'ADMIN' }, r.insertId);
      this.dir.invalidate();
      await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'employee.create', entity: 'employee', entityId: r.insertId, after: created, ...meta });
      return created;
    } catch (e) {
      if (isDupError(e)) {
        const field = String((e as Error).message).includes('uq_emp_phone') ? 'phone' : 'employeeCode';
        throw new AppError('DUPLICATE', `An employee with this ${field === 'phone' ? 'phone number' : 'code'} already exists`, 409, [{ field, code: 'duplicate', message: 'Already in use' }]);
      }
      throw e;
    }
  }

  async update(who: AdminPrincipal, id: number, dto: UpdateEmployeeDto, meta: ReqMeta) {
    const before = this.view(await this.getRow(who, id));
    const sets: string[] = [];
    const params: Param[] = [];
    const put = (col: string, v: Param) => (sets.push(`${col} = ?`), params.push(v));
    if (dto.name !== undefined) put('name', dto.name.trim());
    if (dto.phone !== undefined) put('phone', dto.phone);
    if (dto.email !== undefined) put('email', dto.email ? dto.email.toLowerCase() : null);
    if (dto.managerId !== undefined) put('manager_id', await this.checkManager(who.companyId, dto.managerId));
    if (dto.team !== undefined) put('team', dto.team);
    if (dto.workDays !== undefined) put('work_days', dto.workDays);
    if (dto.status !== undefined) put('status', dto.status);
    if (dto.shiftStart !== undefined || dto.shiftEnd !== undefined) {
      const start = dto.shiftStart ?? before.shiftStart ?? '09:30';
      const end = dto.shiftEnd ?? before.shiftEnd ?? '18:30';
      const problem = shiftProblems(start, end);
      if (problem) throw new AppError('VALIDATION_FAILED', problem, 400, [{ field: 'shiftEnd', code: 'range', message: problem }]);
      put('shift_start', start);
      put('shift_end', end);
    }
    if (!sets.length) return before;
    const sql = `UPDATE employees SET ${sets.join(', ')} WHERE id = ? AND company_id = ?`;
    const values = [...params, id, who.companyId];
    try {
      if (dto.status === 'ACTIVE' && before.status !== 'ACTIVE') await this.companies.withSeat(who.companyId, (conn) => conn.query(sql, values));
      else await this.db.exec(sql, values);
    } catch (e) {
      if (isDupError(e)) throw new AppError('DUPLICATE', 'An employee with this phone number already exists', 409, [{ field: 'phone', code: 'duplicate', message: 'Already in use' }]);
      throw e;
    }
    this.dir.invalidate();
    this.bindings.invalidate(id);
    if (dto.status && dto.status !== 'ACTIVE') await this.tokens.revokeSubject(who.companyId, 'EMPLOYEE', id);
    const after = await this.get(who, id);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'employee.update', entity: 'employee', entityId: id, before, after, ...meta });
    return after;
  }

  async remove(who: AdminPrincipal, id: number, meta: ReqMeta) {
    const before = this.view(await this.getRow(who, id));
    const suffix = '~' + id;
    await this.db.exec(
      "UPDATE employees SET deleted_at = NOW(3), status = 'EXITED', employee_code = LEFT(CONCAT(employee_code, ?), 20), phone = LEFT(CONCAT('0', id), 10) WHERE id = ? AND company_id = ?",
      [suffix, id, who.companyId],
    );
    await this.db.exec('UPDATE devices SET is_active = 0, unbound_at = NOW(3) WHERE employee_id = ? AND is_active = 1', [id]);
    await this.tokens.revokeSubject(who.companyId, 'EMPLOYEE', id);
    this.bindings.invalidate(id);
    this.dir.invalidate();
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'employee.delete', entity: 'employee', entityId: id, before, ...meta });
    return { deleted: true };
  }

  async resetPassword(who: AdminPrincipal, id: number, password: string, meta: ReqMeta) {
    const e = await this.getRow(who, id);
    const pw = passwordProblems(password, [e.employee_code, e.phone]);
    if (pw) throw new AppError('VALIDATION_FAILED', pw, 400, [{ field: 'password', code: 'weak', message: pw }]);
    await this.db.exec('UPDATE employees SET password_hash = ?, failed_login_count = 0, locked_until = NULL WHERE id = ?', [await this.hasher.hash(password), id]);
    await this.tokens.revokeSubject(who.companyId, 'EMPLOYEE', id);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'employee.reset_password', entity: 'employee', entityId: id, ...meta });
    return { reset: true };
  }

  async resetDevice(who: AdminPrincipal, id: number, meta: ReqMeta) {
    const e = await this.getRow(who, id);
    const dev = await this.db.one<{ id: number; device_id: string; fcm_token: string | null }>('SELECT id, device_id, fcm_token FROM devices WHERE employee_id = ? AND is_active = 1', [id]);
    if (dev) await this.db.exec('UPDATE devices SET is_active = 0, unbound_at = NOW(3) WHERE id = ?', [dev.id]);
    await this.tokens.revokeSubject(who.companyId, 'EMPLOYEE', id);
    this.bindings.invalidate(id);
    const push = dev ? await this.push.toEmployee(id, 'DEVICE_UNBOUND', {}, dev.fcm_token) : { sent: false, reason: 'NO_DEVICE' };
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'employee.reset_device', entity: 'employee', entityId: id, before: dev ? { deviceId: dev.device_id } : null, ...meta });
    return { reset: true, employeeCode: e.employee_code, previousDeviceId: dev?.device_id ?? null, push };
  }

  async locateNow(who: AdminPrincipal, id: number) {
    await this.getRow(who, id);
    return this.push.toEmployee(id, 'LOCATE_NOW');
  }

  async importCsv(who: AdminPrincipal, csv: string, dryRun: boolean, meta: ReqMeta) {
    const rows = parseCsv(csv);
    if (rows.length < 2) throw new AppError('VALIDATION_FAILED', 'The file has no data rows');
    const header = rows[0].map((h) => h.trim());
    const need = ['employeeCode', 'name', 'phone', 'password'];
    const missing = need.filter((n) => !header.includes(n));
    if (missing.length) throw new AppError('VALIDATION_FAILED', 'Missing columns: ' + missing.join(', '));
    if (rows.length > 1001) throw new AppError('VALIDATION_FAILED', 'Import at most 1000 rows at a time');
    const managers = await this.db.q<{ id: number; email: string }>('SELECT id, email FROM users WHERE company_id = ? AND deleted_at IS NULL', [who.companyId]);
    const managerByEmail = new Map(managers.map((m) => [m.email.toLowerCase(), Number(m.id)]));
    const report: Array<{ row: number; employeeCode: string; ok: boolean; id?: string; errors: Array<{ field: string; message: string }> }> = [];
    const seenCodes = new Set<string>();
    const seenPhones = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const rec = Object.fromEntries(header.map((h, j) => [h, (rows[i][j] ?? '').trim()]));
      if (Object.values(rec).every((v) => !v)) continue;
      const errors: Array<{ field: string; message: string }> = [];
      const code = (rec.employeeCode ?? '').toUpperCase();
      if (!PATTERNS.employeeCode.test(code)) errors.push({ field: 'employeeCode', message: '3-20 capital letters, digits or -' });
      if (!PATTERNS.name.test(rec.name ?? '')) errors.push({ field: 'name', message: "2-80 letters, spaces, . ' -" });
      if (!PATTERNS.phone.test(rec.phone ?? '')) errors.push({ field: 'phone', message: '10-digit Indian mobile number' });
      const pw = passwordProblems(rec.password ?? '', [code, rec.phone]);
      if (pw) errors.push({ field: 'password', message: pw });
      if (rec.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rec.email)) errors.push({ field: 'email', message: 'Invalid email' });
      if (rec.shiftStart || rec.shiftEnd) {
        const s = shiftProblems(rec.shiftStart || '09:30', rec.shiftEnd || '18:30');
        if (s) errors.push({ field: 'shiftEnd', message: s });
      }
      let managerId: number | null = null;
      if (rec.managerEmail) {
        managerId = managerByEmail.get(rec.managerEmail.toLowerCase()) ?? null;
        if (!managerId) errors.push({ field: 'managerEmail', message: 'No dashboard user with this email' });
      }
      const codeProblem = await this.companies.employeeCodeProblem(who.companyId, code);
      if (codeProblem) errors.push({ field: 'employeeCode', message: codeProblem });
      if (seenCodes.has(code)) errors.push({ field: 'employeeCode', message: 'Duplicate in file' });
      if (seenPhones.has(rec.phone)) errors.push({ field: 'phone', message: 'Duplicate in file' });
      seenCodes.add(code);
      seenPhones.add(rec.phone);
      if (!errors.length) {
        const clash = await this.db.one<{ employee_code: string; phone: string }>('SELECT employee_code, phone FROM employees WHERE company_id = ? AND (employee_code = ? OR phone = ?)', [who.companyId, code, rec.phone]);
        if (clash) errors.push({ field: clash.employee_code === code ? 'employeeCode' : 'phone', message: 'Already exists' });
      }
      if (errors.length || dryRun) {
        report.push({ row: i + 1, employeeCode: code, ok: !errors.length, errors });
        continue;
      }
      const values = [who.companyId, code, rec.name, rec.phone, rec.email?.toLowerCase() || null, await this.hasher.hash(rec.password), managerId, rec.team || null, rec.shiftStart || null, rec.shiftEnd || null];
      try {
        const id = await this.companies.withSeat(who.companyId, async (conn) => {
          const [r] = await conn.query('INSERT INTO employees (company_id, employee_code, name, phone, email, password_hash, manager_id, team, shift_start, shift_end) VALUES (?,?,?,?,?,?,?,?,?,?)', values);
          return (r as { insertId: number }).insertId;
        });
        report.push({ row: i + 1, employeeCode: code, ok: true, id: String(id), errors: [] });
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        report.push({ row: i + 1, employeeCode: code, ok: false, errors: [{ field: 'employeeCode', message: e.message }] });
      }
    }
    this.dir.invalidate();
    const created = report.filter((r) => r.ok && r.id).length;
    if (!dryRun) await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'employee.import', entity: 'employee', after: { created, failed: report.filter((r) => !r.ok).length }, ...meta });
    return { dryRun, total: report.length, valid: report.filter((r) => r.ok).length, created, rows: report };
  }
}

export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') (row.push(cell), (cell = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) (row.push(cell), out.push(row));
  return out;
}
