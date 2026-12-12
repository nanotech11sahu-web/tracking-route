import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { FOLLOW_UP_REQUIRED_RESULTS, LIMITS, PATTERNS, REMARKS_REQUIRED_RESULTS, stripHtml, VISIT_OUTCOMES, VISIT_PURPOSES, VISIT_RESULTS, type VisitResult } from '@fieldtrack/shared';
import { DbService, Param } from '../db/db.service';
import { AppError, isDupError, notFound } from '../common/errors';
import { haversine, validCoord } from '../common/geo';
import { decodeCursor, encodeCursor, fullAddress, pageNo, parseJson, sid } from '../common/ids';
import { istDate, iso } from '../common/time';
import { scopeClause } from '../common/scope';
import type { AdminPrincipal, EmployeePrincipal } from '../auth/auth.types';
import type { ReqMeta } from '../auth/decorators';
import { AuditService } from '../audit/audit.service';
import { FileService } from '../files/file.service';
import { SettingsService } from '../settings/settings.service';
import { WsHub } from '../live/ws.hub';
import { SessionProcessor } from '../tracking/session-processor.service';
import { LiveService } from '../live/live.service';
import { MapsService } from '../maps/maps.service';

const MOVING_KMH = 20;
const SHORT_VISIT_S = 120;

const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
const note = z.string().max(LIMITS.maxNoteLength).transform((s) => stripHtml(s)).optional();

export const checkInSchema = z
  .object({
    clientVisitId: z.string().min(8).max(64),
    sessionId: z.string().regex(/^\d{1,18}$/),
    clientId: z.string().regex(/^\d{1,18}$/).optional(),
    newClient: z
      .union([z.string(), z.record(z.unknown())])
      .optional()
      .transform((v, ctx) => {
        if (v === undefined || v === '') return undefined;
        try {
          return typeof v === 'string' ? JSON.parse(v) : v;
        } catch {
          ctx.addIssue({ code: 'custom', message: 'newClient must be JSON' });
          return z.NEVER;
        }
      })
      .pipe(z.object({ name: z.string().trim().min(2).max(120), phone: z.string().regex(PATTERNS.phone).optional(), type: z.string().max(40).optional() }).strict().optional()),
    lat: num(-90, 90),
    lng: num(-180, 180),
    accuracyM: num(0, 5000).optional(),
    recordedAt: z.coerce.number().int().positive(),
    note,
  })
  .strict()
  .refine((v) => !!v.clientId !== !!v.newClient, { message: 'Send either clientId or newClient', path: ['clientId'] });

export const checkOutSchema = z
  .object({
    outcome: z.enum(VISIT_OUTCOMES),
    note,
    lat: num(-90, 90).optional(),
    lng: num(-180, 180).optional(),
    recordedAt: z.coerce.number().int().positive().optional(),
  })
  .strict();

/** Visit check-in at a business (the new flow): pick the business first, then check in with a photo. */
export const startSchema = z
  .object({
    clientVisitId: z.string().min(8).max(64),
    sessionId: z.string().regex(/^\d{1,18}$/),
    businessId: z.string().regex(/^\d{1,18}$/),
    purpose: z.enum(VISIT_PURPOSES),
    lat: num(-90, 90),
    lng: num(-180, 180),
    accuracyM: num(0, 5000).optional(),
    recordedAt: z.coerce.number().int().positive(),
    note,
  })
  .strict();

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const endSchema = z
  .object({
    result: z.enum(VISIT_RESULTS),
    remarks: note,
    followUpDate: z.preprocess((v) => (v === '' || v === null ? undefined : v), dateOnly.optional()),
    lat: num(-90, 90).optional(),
    lng: num(-180, 180).optional(),
    accuracyM: num(0, 5000).optional(),
    recordedAt: z.coerce.number().int().positive().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const today = istDate();
    const max = istDate(new Date(Date.now() + LIMITS.maxFollowUpDays * 86400000));
    if (FOLLOW_UP_REQUIRED_RESULTS.includes(v.result) && !v.followUpDate) ctx.addIssue({ code: 'custom', path: ['followUpDate'], message: 'Pick a follow-up date for this result' });
    if (v.followUpDate && v.followUpDate < today) ctx.addIssue({ code: 'custom', path: ['followUpDate'], message: 'Follow-up date cannot be in the past' });
    if (v.followUpDate && v.followUpDate > max) ctx.addIssue({ code: 'custom', path: ['followUpDate'], message: `Follow-up date must be within ${LIMITS.maxFollowUpDays} days` });
    if (REMARKS_REQUIRED_RESULTS.includes(v.result) && !v.remarks?.trim()) ctx.addIssue({ code: 'custom', path: ['remarks'], message: 'Write what happened in the remarks' });
  });

interface VisitRow {
  id: number;
  session_id: number;
  employee_id: number;
  client_id: number;
  client_visit_id: string;
  check_in_at: Date;
  check_in_lat: number;
  check_in_lng: number;
  check_in_accuracy_m: number | null;
  check_in_distance_from_client_m: number | null;
  check_out_at: Date | null;
  check_out_lat: number | null;
  check_out_lng: number | null;
  outcome: string | null;
  note: string | null;
  photo_ids: unknown;
  flags: unknown;
  business_id: number | null;
  purpose: string | null;
  result: string | null;
  follow_up_date: string | Date | null;
  check_in_address: string | null;
  check_out_address: string | null;
  business_name?: string | null;
  business_contact?: string | null;
  business_mobile?: string | null;
  business_address?: string | null;
  business_city?: string | null;
  client_name?: string;
  client_lat?: number;
  client_lng?: number;
  client_radius_m?: number;
  client_verified?: number;
  employee_name?: string;
  employee_code?: string;
}

@Injectable()
export class VisitsService {
  constructor(
    private readonly db: DbService,
    private readonly files: FileService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly hub: WsHub,
    private readonly processor: SessionProcessor,
    private readonly live: LiveService,
    private readonly maps: MapsService,
  ) {}

  view(v: VisitRow) {
    const photos = parseJson<string[]>(v.photo_ids, []);
    return {
      id: String(v.id), sessionId: String(v.session_id), employeeId: String(v.employee_id), employeeName: v.employee_name ?? null, employeeCode: v.employee_code ?? null,
      businessId: sid(v.business_id), businessName: v.business_name ?? null, businessContact: v.business_contact ?? null, businessMobile: v.business_mobile ?? null, businessAddress: fullAddress(v.business_address, v.business_city),
      purpose: v.purpose, result: v.result, remarks: v.note, followUpDate: v.follow_up_date ? (v.follow_up_date instanceof Date ? istDate(v.follow_up_date) : String(v.follow_up_date).slice(0, 10)) : null,
      checkInAddress: v.check_in_address, checkOutAddress: v.check_out_address, open: !v.check_out_at,
      clientId: sid(v.client_id), clientName: v.business_name ?? v.client_name ?? null, clientLat: v.client_lat ?? null, clientLng: v.client_lng ?? null, clientRadiusM: v.client_radius_m ?? null,
      clientVerified: v.client_verified === undefined ? null : !!v.client_verified, clientVisitId: v.client_visit_id,
      checkInAt: iso(v.check_in_at), checkInLat: v.check_in_lat, checkInLng: v.check_in_lng, checkInDistanceFromClientM: v.check_in_distance_from_client_m,
      checkOutAt: iso(v.check_out_at), checkOutLat: v.check_out_lat, checkOutLng: v.check_out_lng, durationS: v.check_out_at ? Math.round((new Date(v.check_out_at).getTime() - new Date(v.check_in_at).getTime()) / 1000) : null,
      outcome: v.outcome, note: v.note, photoKeys: photos.map((p) => encodeURIComponent(p)), flags: parseJson<string[]>(v.flags, []),
    };
  }

  private readonly select = `SELECT v.*, c.name AS client_name, c.lat AS client_lat, c.lng AS client_lng, c.radius_m AS client_radius_m, c.verified AS client_verified, e.name AS employee_name, e.employee_code,
      b.name AS business_name, b.contact_name AS business_contact, b.mobile AS business_mobile, b.address AS business_address, b.city AS business_city
    FROM visits v LEFT JOIN clients c ON c.id = v.client_id LEFT JOIN businesses b ON b.id = v.business_id JOIN employees e ON e.id = v.employee_id`;

  /** One check-in or check-out at a time per employee, so two taps cannot open two visits. */
  private async withEmployeeLock<T>(employeeId: number, fn: () => Promise<T>): Promise<T> {
    const conn = await this.db.pool.getConnection();
    try {
      const [rows] = await conn.query('SELECT GET_LOCK(?, 10) AS got', ['visit:' + employeeId]);
      if ((rows as Array<{ got: number }>)[0]?.got !== 1) throw new AppError('CONFLICT', 'Another visit action is in progress. Try again.');
      try {
        return await fn();
      } finally {
        await conn.query('SELECT RELEASE_LOCK(?)', ['visit:' + employeeId]).catch(() => undefined);
      }
    } finally {
      conn.release();
    }
  }

  async openVisit(companyId: number, employeeId: number) {
    return this.db.one<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.employee_id = ? AND v.check_out_at IS NULL ORDER BY v.id DESC LIMIT 1`, [companyId, employeeId]);
  }

  private async setLiveVisit(companyId: number, employeeId: number, v: VisitRow | null) {
    const state = await this.live.patch(companyId, employeeId, { currentVisit: v ? { id: String(v.id), businessName: v.business_name ?? v.client_name ?? 'Visit', since: new Date(v.check_in_at).toISOString() } : null });
    this.hub.emit(companyId, employeeId, 'employee.status', { employeeId: String(employeeId), status: state.status, since: state.since, currentVisit: state.currentVisit ?? null });
  }

  private fillAddress(companyId: number, visitId: number, column: 'check_in_address' | 'check_out_address', lat: number, lng: number) {
    void this.maps
      .reverse(companyId, lat, lng)
      .then((a) => (a ? this.db.exec(`UPDATE visits SET ${column} = ? WHERE id = ?`, [a.slice(0, 255), visitId]) : undefined))
      .catch(() => undefined);
  }

  /** Check in at a business. Rules: punched in for the day, no other visit open, a business that is active, a photo and a location. */
  async start(who: EmployeePrincipal, input: z.infer<typeof startSchema>, photo: Buffer | undefined, meta: ReqMeta) {
    return this.withEmployeeLock(who.id, async () => {
      const existing = await this.db.one<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.client_visit_id = ?`, [who.companyId, input.clientVisitId]);
      if (existing) {
        if (Number(existing.employee_id) !== who.id) throw new AppError('CONFLICT', 'This clientVisitId belongs to another visit');
        return { visit: this.view(existing), replayed: true };
      }
      const session = await this.db.one<{ id: number; status: string }>('SELECT id, status FROM work_sessions WHERE id = ? AND company_id = ? AND employee_id = ?', [Number(input.sessionId), who.companyId, who.id]);
      if (!session || session.status !== 'OPEN') throw new AppError('SESSION_NOT_OPEN', 'Punch in for the day before checking in at a shop');
      const open = await this.openVisit(who.companyId, who.id);
      if (open) throw new AppError('VISIT_OPEN', `You are still checked in at ${open.business_name ?? open.client_name ?? 'another shop'}. Check out there first.`, 409, [{ field: 'visit', code: 'open', message: String(open.id) }]);
      const business = await this.db.one<{ id: number; name: string; is_active: number }>('SELECT id, name, is_active FROM businesses WHERE id = ? AND company_id = ?', [Number(input.businessId), who.companyId]);
      if (!business) throw notFound('Business');
      if (!business.is_active) throw new AppError('BUSINESS_INACTIVE', `${business.name} has been deactivated by the office`);
      const c = validCoord(input.lat, input.lng);
      if (!c) throw new AppError('INVALID_COORD', 'Turn on location to check in');
      if (!photo?.length) {
        if (!this.files.configured) throw new AppError('STORAGE_UNAVAILABLE', 'Photo storage is not configured on the server');
        throw new AppError('VALIDATION_FAILED', 'Take a photo of the shop to check in', 400, [{ field: 'photo', code: 'required', message: 'Attach the check-in photo' }]);
      }
      const flags: string[] = [];
      const near = await this.db.q<{ speed_mps: number | null }>('SELECT speed_mps FROM location_points WHERE session_id = ? AND recorded_at BETWEEN ? AND ? AND speed_mps IS NOT NULL', [
        session.id, new Date(input.recordedAt - 120000), new Date(input.recordedAt + 120000),
      ]);
      if (near.some((p) => (p.speed_mps ?? 0) * 3.6 > MOVING_KMH)) flags.push('MOVING_AT_CHECKIN');
      const photoId = await this.files.uploadImage(who.companyId, 'visits', photo, LIMITS.maxSelfieBytes);
      const at = new Date(Math.min(input.recordedAt, Date.now()));
      try {
        const r = await this.db.exec(
          `INSERT INTO visits (company_id, session_id, employee_id, client_id, business_id, client_visit_id, purpose, check_in_at, check_in_lat, check_in_lng, check_in_accuracy_m, note, photo_ids, flags)
           VALUES (?,?,?,NULL,?,?,?,?,?,?,?,?,?,?)`,
          [who.companyId, session.id, who.id, business.id, input.clientVisitId, input.purpose, at, c.lat, c.lng, input.accuracyM ?? null, input.note ?? null, JSON.stringify([photoId]), JSON.stringify(flags)],
        );
        this.fillAddress(who.companyId, r.insertId, 'check_in_address', c.lat, c.lng);
        const v = (await this.byId(who.companyId, r.insertId)) as VisitRow;
        this.emit(who.companyId, v);
        await this.setLiveVisit(who.companyId, who.id, v);
        await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'visit.check_in', entity: 'visit', entityId: r.insertId, after: { businessId: String(business.id), purpose: input.purpose, flags }, ...meta });
        return { visit: this.view(v), replayed: false };
      } catch (e) {
        await this.files.delete(photoId).catch(() => undefined);
        if (isDupError(e)) {
          const again = await this.db.one<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.client_visit_id = ?`, [who.companyId, input.clientVisitId]);
          if (again) return { visit: this.view(again), replayed: true };
        }
        throw e;
      }
    });
  }

  /** Check out of a visit with the result. Only the employee who checked in can do it; a second call returns the saved visit. */
  async end(who: EmployeePrincipal, id: number, input: z.infer<typeof endSchema>, meta: ReqMeta) {
    return this.withEmployeeLock(who.id, async () => {
      const v = await this.byId(who.companyId, id);
      if (!v || Number(v.employee_id) !== who.id) throw notFound('Visit');
      if (v.check_out_at) return { visit: this.view(v), replayed: true };
      const c = input.lat !== undefined && input.lng !== undefined ? validCoord(input.lat, input.lng) : null;
      const inAt = new Date(v.check_in_at).getTime();
      const at = new Date(Math.max(inAt, Math.min(input.recordedAt ?? Date.now(), Date.now())));
      const flags = new Set(parseJson<string[]>(v.flags, []));
      if ((at.getTime() - inAt) / 1000 < SHORT_VISIT_S) flags.add('SHORT_VISIT');
      await this.db.exec('UPDATE visits SET check_out_at = ?, check_out_lat = ?, check_out_lng = ?, result = ?, follow_up_date = ?, note = ?, flags = ? WHERE id = ? AND check_out_at IS NULL', [
        at, c?.lat ?? null, c?.lng ?? null, input.result, input.followUpDate ?? null, input.remarks ?? v.note ?? null, JSON.stringify([...flags]), id,
      ]);
      if (c) this.fillAddress(who.companyId, id, 'check_out_address', c.lat, c.lng);
      const after = (await this.byId(who.companyId, id)) as VisitRow;
      this.emit(who.companyId, after);
      await this.setLiveVisit(who.companyId, who.id, null);
      this.processor.schedule(Number(v.session_id), 500);
      await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'visit.check_out', entity: 'visit', entityId: id, after: { result: input.result, followUpDate: input.followUpDate ?? null }, ...meta });
      return { visit: this.view(after), replayed: false };
    });
  }

  /** Closes a visit left open when the day ends without the employee checking out (shift end, admin force close). */
  async autoClose(companyId: number, employeeId: number, at: Date) {
    const open = await this.db.q<VisitRow>('SELECT * FROM visits WHERE company_id = ? AND employee_id = ? AND check_out_at IS NULL', [companyId, employeeId]);
    for (const v of open) {
      const flags = new Set(parseJson<string[]>(v.flags, []));
      flags.add('AUTO_CLOSED');
      const end = new Date(Math.max(new Date(v.check_in_at).getTime(), at.getTime()));
      await this.db.exec('UPDATE visits SET check_out_at = ?, flags = ? WHERE id = ? AND check_out_at IS NULL', [end, JSON.stringify([...flags]), v.id]);
    }
    if (open.length) await this.live.patch(companyId, employeeId, { currentVisit: null });
    return open.length;
  }

  private async byId(companyId: number, id: number) {
    return this.db.one<VisitRow>(`${this.select} WHERE v.id = ? AND v.company_id = ?`, [id, companyId]);
  }

  private emit(companyId: number, v: VisitRow) {
    this.hub.emit(companyId, v.employee_id, 'visit.updated', this.view(v));
  }

  async checkIn(who: EmployeePrincipal, input: z.infer<typeof checkInSchema>, photo: Buffer | undefined, meta: ReqMeta) {
    const existing = await this.db.one<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.client_visit_id = ?`, [who.companyId, input.clientVisitId]);
    if (existing) {
      if (Number(existing.employee_id) !== who.id) throw new AppError('CONFLICT', 'This clientVisitId belongs to another visit');
      return { visit: this.view(existing), replayed: true };
    }
    const session = await this.db.one<{ id: number; status: string }>('SELECT id, status FROM work_sessions WHERE id = ? AND company_id = ? AND employee_id = ?', [Number(input.sessionId), who.companyId, who.id]);
    if (!session || session.status !== 'OPEN') throw new AppError('SESSION_NOT_OPEN', 'Punch in before checking in at a client');
    const open = await this.db.one('SELECT id FROM visits WHERE company_id = ? AND employee_id = ? AND check_out_at IS NULL', [who.companyId, who.id]);
    if (open) throw new AppError('CONFLICT', 'Check out of your current visit first');
    const c = validCoord(input.lat, input.lng);
    if (!c) throw new AppError('INVALID_COORD', 'A valid location is needed to check in');
    const flags: string[] = [];
    let clientId: number;
    if (input.clientId) {
      const client = await this.db.one<{ id: number }>('SELECT id FROM clients WHERE id = ? AND company_id = ? AND deleted_at IS NULL', [Number(input.clientId), who.companyId]);
      if (!client) throw notFound('Client');
      clientId = Number(client.id);
    } else {
      const nc = input.newClient as { name: string; phone?: string; type?: string };
      const cfg = await this.settings.get(who.companyId);
      const r = await this.db.exec('INSERT INTO clients (company_id, name, phone, type, lat, lng, radius_m, created_by_employee_id, verified) VALUES (?,?,?,?,?,?,?,?,0)', [
        who.companyId, nc.name, nc.phone ?? null, nc.type ?? null, c.lat, c.lng, cfg.visitRadiusM, who.id,
      ]);
      clientId = r.insertId;
    }
    const client = (await this.db.one<{ lat: number; lng: number; radius_m: number; verified: number }>('SELECT lat, lng, radius_m, verified FROM clients WHERE id = ?', [clientId])) as { lat: number; lng: number; radius_m: number; verified: number };
    const dist = Math.round(haversine(c.lat, c.lng, client.lat, client.lng));
    if (dist > client.radius_m) flags.push('FAR_FROM_CLIENT');
    if (!client.verified) flags.push('NEW_CLIENT_UNVERIFIED');
    const near = await this.db.q<{ speed_mps: number | null }>('SELECT speed_mps FROM location_points WHERE session_id = ? AND recorded_at BETWEEN ? AND ? AND speed_mps IS NOT NULL', [
      session.id, new Date(input.recordedAt - 120000), new Date(input.recordedAt + 120000),
    ]);
    if (near.some((p) => (p.speed_mps ?? 0) * 3.6 > MOVING_KMH)) flags.push('MOVING_AT_CHECKIN');
    const photoId = photo?.length ? await this.files.uploadImage(who.companyId, 'visits', photo, LIMITS.maxSelfieBytes) : null;
    const at = new Date(Math.min(input.recordedAt, Date.now()));
    try {
      const r = await this.db.exec(
        `INSERT INTO visits (company_id, session_id, employee_id, client_id, client_visit_id, check_in_at, check_in_lat, check_in_lng, check_in_accuracy_m, check_in_distance_from_client_m, note, photo_ids, flags)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [who.companyId, session.id, who.id, clientId, input.clientVisitId, at, c.lat, c.lng, input.accuracyM ?? null, dist, input.note ?? null, JSON.stringify(photoId ? [photoId] : []), JSON.stringify(flags)],
      );
      const v = (await this.byId(who.companyId, r.insertId)) as VisitRow;
      this.emit(who.companyId, v);
      await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'visit.check_in', entity: 'visit', entityId: r.insertId, after: { clientId, flags }, ...meta });
      return { visit: this.view(v), replayed: false };
    } catch (e) {
      if (photoId) await this.files.delete(photoId);
      if (isDupError(e)) {
        const again = await this.db.one<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.client_visit_id = ?`, [who.companyId, input.clientVisitId]);
        if (again) return { visit: this.view(again), replayed: true };
      }
      throw e;
    }
  }

  async checkOut(who: EmployeePrincipal, id: number, input: z.infer<typeof checkOutSchema>, photo: Buffer | undefined, meta: ReqMeta) {
    const v = await this.byId(who.companyId, id);
    if (!v || Number(v.employee_id) !== who.id) throw notFound('Visit');
    if (v.check_out_at) return { visit: this.view(v), replayed: true };
    const c = input.lat !== undefined && input.lng !== undefined ? validCoord(input.lat, input.lng) : null;
    const at = new Date(Math.min(input.recordedAt ?? Date.now(), Date.now()));
    const flags = new Set(parseJson<string[]>(v.flags, []));
    if ((at.getTime() - new Date(v.check_in_at).getTime()) / 1000 < SHORT_VISIT_S) flags.add('SHORT_VISIT');
    const photos = parseJson<string[]>(v.photo_ids, []);
    if (photo?.length) photos.push(await this.files.uploadImage(who.companyId, 'visits', photo, LIMITS.maxSelfieBytes));
    await this.db.exec('UPDATE visits SET check_out_at = ?, check_out_lat = ?, check_out_lng = ?, outcome = ?, note = COALESCE(?, note), photo_ids = ?, flags = ? WHERE id = ?', [
      at, c?.lat ?? null, c?.lng ?? null, input.outcome, input.note ?? null, JSON.stringify(photos), JSON.stringify([...flags]), id,
    ]);
    const after = (await this.byId(who.companyId, id)) as VisitRow;
    this.emit(who.companyId, after);
    this.processor.schedule(Number(v.session_id), 500);
    await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'visit.check_out', entity: 'visit', entityId: id, after: { outcome: input.outcome }, ...meta });
    return { visit: this.view(after), replayed: false };
  }

  async list(who: AdminPrincipal, f: VisitFilter) {
    const scope = scopeClause(who, 'e');
    const where = ['v.company_id = ?', 'v.check_in_at BETWEEN ? AND ?', scope.sql];
    const params: Param[] = [who.companyId, f.from, f.to, ...scope.params];
    if (f.employeeId) (where.push('v.employee_id = ?'), params.push(f.employeeId));
    if (f.clientId) (where.push('v.client_id = ?'), params.push(f.clientId));
    if (f.outcome) (where.push('v.outcome = ?'), params.push(f.outcome));
    if (f.flagged) where.push("JSON_LENGTH(v.flags) > 0");
    if (!f.includeOld) where.push('v.business_id IS NOT NULL');
    if (f.businessId) (where.push('v.business_id = ?'), params.push(f.businessId));
    if (f.purpose) (where.push('v.purpose = ?'), params.push(f.purpose));
    if (f.result) (where.push('v.result = ?'), params.push(f.result));
    if (f.team) (where.push('e.team = ?'), params.push(f.team));
    if (f.state === 'open') where.push('v.check_out_at IS NULL');
    if (f.state === 'closed') where.push('v.check_out_at IS NOT NULL');
    if (f.followUp === 'due') (where.push('v.follow_up_date IS NOT NULL AND v.follow_up_date <= ?'), params.push(istDate()));
    if (f.followUp === 'upcoming') (where.push('v.follow_up_date > ?'), params.push(istDate()));
    if (f.followUp === 'any') where.push('v.follow_up_date IS NOT NULL');
    if (f.search) {
      const like = '%' + f.search.trim().replace(/[%_\\]/g, '\\$&') + '%';
      where.push('(b.name LIKE ? OR b.mobile LIKE ? OR c.name LIKE ? OR e.name LIKE ? OR e.employee_code LIKE ?)');
      params.push(like, like, like, like, like);
    }
    const page = pageNo(f.page);
    const cur = page ? null : decodeCursor(f.cursor);
    let total: number | undefined;
    if (page) {
      total = Number((await this.db.one<{ n: number }>(
        `SELECT COUNT(*) AS n FROM visits v JOIN employees e ON e.id = v.employee_id LEFT JOIN clients c ON c.id = v.client_id LEFT JOIN businesses b ON b.id = v.business_id WHERE ${where.join(' AND ')}`,
        params,
      ))?.n ?? 0);
    }
    if (cur) (where.push('v.id < ?'), params.push(cur));
    const rows = await this.db.q<VisitRow>(`${this.select} WHERE ${where.join(' AND ')} ORDER BY v.id DESC LIMIT ?${page ? ' OFFSET ?' : ''}`, page ? [...params, f.limit, (page - 1) * f.limit] : [...params, f.limit + 1]);
    if (page) return { items: rows.map((r) => this.view(r)), nextCursor: null, total, page };
    return { items: rows.slice(0, f.limit).map((r) => this.view(r)), nextCursor: rows.length > f.limit ? encodeCursor(rows[f.limit - 1].id) : null };
  }

  async exportRows(who: AdminPrincipal, f: VisitFilter, max = 20000) {
    const out: ReturnType<VisitsService['view']>[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.list(who, { ...f, cursor, limit: 100 });
      out.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && out.length < max);
    return out;
  }

  async mine(who: EmployeePrincipal, sessionId?: number) {
    const rows = await this.db.q<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.employee_id = ? ${sessionId ? 'AND v.session_id = ?' : 'AND v.check_in_at >= NOW(3) - INTERVAL 1 DAY'} ORDER BY v.id DESC LIMIT 50`, sessionId ? [who.companyId, who.id, sessionId] : [who.companyId, who.id]);
    return rows.map((r) => this.view(r));
  }

  sid = sid;
}

export interface VisitFilter {
  page?: string;
  from: Date;
  to: Date;
  employeeId?: number;
  clientId?: number;
  businessId?: number;
  outcome?: string;
  purpose?: string;
  result?: string;
  team?: string;
  state?: 'open' | 'closed';
  followUp?: 'due' | 'upcoming' | 'any';
  search?: string;
  flagged?: boolean;
  /** Also list visits made with the old app (no business). Hidden by default. */
  includeOld?: boolean;
  cursor?: string;
  limit: number;
}

export type { VisitResult };
