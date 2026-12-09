import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { LIMITS, PATTERNS, stripHtml, VISIT_OUTCOMES } from '@fieldtrack/shared';
import { DbService, Param } from '../db/db.service';
import { AppError, isDupError, notFound } from '../common/errors';
import { haversine, validCoord } from '../common/geo';
import { decodeCursor, encodeCursor, parseJson, sid } from '../common/ids';
import { iso } from '../common/time';
import { scopeClause } from '../common/scope';
import type { AdminPrincipal, EmployeePrincipal } from '../auth/auth.types';
import type { ReqMeta } from '../auth/decorators';
import { AuditService } from '../audit/audit.service';
import { FileService } from '../files/file.service';
import { SettingsService } from '../settings/settings.service';
import { WsHub } from '../live/ws.hub';
import { SessionProcessor } from '../tracking/session-processor.service';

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
  ) {}

  view(v: VisitRow) {
    const photos = parseJson<string[]>(v.photo_ids, []);
    return {
      id: String(v.id), sessionId: String(v.session_id), employeeId: String(v.employee_id), employeeName: v.employee_name ?? null, employeeCode: v.employee_code ?? null,
      clientId: String(v.client_id), clientName: v.client_name ?? null, clientLat: v.client_lat ?? null, clientLng: v.client_lng ?? null, clientRadiusM: v.client_radius_m ?? null,
      clientVerified: v.client_verified === undefined ? null : !!v.client_verified, clientVisitId: v.client_visit_id,
      checkInAt: iso(v.check_in_at), checkInLat: v.check_in_lat, checkInLng: v.check_in_lng, checkInDistanceFromClientM: v.check_in_distance_from_client_m,
      checkOutAt: iso(v.check_out_at), checkOutLat: v.check_out_lat, checkOutLng: v.check_out_lng, durationS: v.check_out_at ? Math.round((new Date(v.check_out_at).getTime() - new Date(v.check_in_at).getTime()) / 1000) : null,
      outcome: v.outcome, note: v.note, photoKeys: photos.map((p) => encodeURIComponent(p)), flags: parseJson<string[]>(v.flags, []),
    };
  }

  private readonly select = `SELECT v.*, c.name AS client_name, c.lat AS client_lat, c.lng AS client_lng, c.radius_m AS client_radius_m, c.verified AS client_verified, e.name AS employee_name, e.employee_code
    FROM visits v JOIN clients c ON c.id = v.client_id JOIN employees e ON e.id = v.employee_id`;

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

  async list(who: AdminPrincipal, f: { from: Date; to: Date; employeeId?: number; clientId?: number; outcome?: string; flagged?: boolean; cursor?: string; limit: number }) {
    const scope = scopeClause(who, 'e');
    const where = ['v.company_id = ?', 'v.check_in_at BETWEEN ? AND ?', scope.sql];
    const params: Param[] = [who.companyId, f.from, f.to, ...scope.params];
    if (f.employeeId) (where.push('v.employee_id = ?'), params.push(f.employeeId));
    if (f.clientId) (where.push('v.client_id = ?'), params.push(f.clientId));
    if (f.outcome) (where.push('v.outcome = ?'), params.push(f.outcome));
    if (f.flagged) where.push("JSON_LENGTH(v.flags) > 0");
    const cur = decodeCursor(f.cursor);
    if (cur) (where.push('v.id < ?'), params.push(cur));
    const rows = await this.db.q<VisitRow>(`${this.select} WHERE ${where.join(' AND ')} ORDER BY v.id DESC LIMIT ?`, [...params, f.limit + 1]);
    return { items: rows.slice(0, f.limit).map((r) => this.view(r)), nextCursor: rows.length > f.limit ? encodeCursor(rows[f.limit - 1].id) : null };
  }

  async mine(who: EmployeePrincipal, sessionId?: number) {
    const rows = await this.db.q<VisitRow>(`${this.select} WHERE v.company_id = ? AND v.employee_id = ? ${sessionId ? 'AND v.session_id = ?' : 'AND v.check_in_at >= NOW(3) - INTERVAL 1 DAY'} ORDER BY v.id DESC LIMIT 50`, sessionId ? [who.companyId, who.id, sessionId] : [who.companyId, who.id]);
    return rows.map((r) => this.view(r));
  }

  sid = sid;
}
