import { Injectable, Logger } from '@nestjs/common';
import { LIMITS, POINT_FLAGS } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError, isDupError, notFound } from '../common/errors';
import { validCoord } from '../common/geo';
import { istDayStart, iso } from '../common/time';
import { scopeClause } from '../common/scope';
import { fullAddress, parseJson } from '../common/ids';
import type { AdminPrincipal, EmployeePrincipal } from '../auth/auth.types';
import type { ReqMeta } from '../auth/decorators';
import { AuditService } from '../audit/audit.service';
import { AlertsService } from '../alerts/alerts.service';
import { SettingsService } from '../settings/settings.service';
import { FileService } from '../files/file.service';
import { LiveService } from '../live/live.service';
import { WsHub } from '../live/ws.hub';
import { NotificationsService } from '../notifications/notifications.service';
import { SessionProcessor } from '../tracking/session-processor.service';
import { PunchInInput, PunchOutInput } from './attendance.schemas';
import { VisitsService } from '../visits/visits.service';
import { GeofenceService } from './geofence.service';
import { SessionRow, SessionsRepository } from './sessions.repository';

const OFFLINE_WINDOW_MS = 24 * 3600000;

@Injectable()
export class AttendanceService {
  private readonly log = new Logger('Attendance');

  constructor(
    private readonly db: DbService,
    private readonly sessions: SessionsRepository,
    private readonly settings: SettingsService,
    private readonly files: FileService,
    private readonly alerts: AlertsService,
    private readonly audit: AuditService,
    private readonly live: LiveService,
    private readonly hub: WsHub,
    private readonly push: NotificationsService,
    private readonly processor: SessionProcessor,
    private readonly fences: GeofenceService,
    private readonly visits: VisitsService,
  ) {}

  private appVersionCode(header: string | undefined, build?: number): number | null {
    if (build !== undefined) return build;
    if (header && /^\d+$/.test(header)) return Number(header);
    return null;
  }

  async punchIn(who: EmployeePrincipal, input: PunchInInput, selfie: Buffer | undefined, ctx: { appVersion?: string; skewMs?: number; meta: ReqMeta }) {
    const existing = await this.sessions.byClientId(who.companyId, input.clientSessionId);
    if (existing) {
      if (Number(existing.employee_id) !== who.id) throw new AppError('CONFLICT', 'This clientSessionId belongs to another session');
      return { session: this.sessions.view(existing), replayed: true };
    }
    const cfg = await this.settings.get(who.companyId);
    const versionCode = this.appVersionCode(ctx.appVersion, input.deviceState?.appBuild);
    if (versionCode !== null && versionCode < cfg.minSupportedVersionCode) throw new AppError('APP_VERSION_UNSUPPORTED', 'Please update the app to punch in');
    const consent = await this.db.one('SELECT id FROM consents WHERE company_id = ? AND employee_id = ? AND version = ?', [who.companyId, who.id, cfg.consentVersion]);
    if (!consent) throw new AppError('CONSENT_REQUIRED', 'Please read and accept the tracking notice first');
    if (await this.sessions.open(who.companyId, who.id)) throw new AppError('ALREADY_ON_DUTY', 'You are already punched in');
    const c = validCoord(input.lat, input.lng);
    if (!c) throw new AppError('INVALID_COORD', 'A valid location is needed to punch in');
    const ds = input.deviceState;
    if (input.isMock || (ds?.mockAppDetected?.length ?? 0) > 0) {
      await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, type: 'MOCK_LOCATION', severity: 'CRITICAL', message: 'Punch-in attempted with fake GPS', dedupeKey: `MOCK_PUNCH:${who.id}:${new Date().toISOString().slice(0, 10)}` });
      throw new AppError('MOCK_LOCATION', 'Fake location detected. Turn it off to punch in.');
    }
    if (input.faceCheck?.blinkPassed === false || input.faceCheck?.faces === 0) throw new AppError('FACE_CHECK_FAILED', 'Face check failed. Look at the camera and blink.');
    if (ds?.signatureMismatch) throw new AppError('SIGNATURE_MISMATCH', 'This copy of the app is not genuine. Install it from the company link.');
    const flags: string[] = [];
    if (ds?.isRooted) flags.push('ROOTED');
    if (ds?.isEmulator) flags.push('EMULATOR');
    if (ds?.devOptionsEnabled) flags.push('DEV_OPTIONS');
    if (cfg.blockRiskyDevices && flags.length) throw new AppError('RISKY_DEVICE', 'This phone is not allowed for punch-in (' + flags.join(', ').toLowerCase() + ')');
    if (input.accuracyM !== undefined && input.accuracyM > cfg.maxAccuracyM) flags.push('LOW_ACCURACY_PUNCH');
    if (ctx.skewMs !== undefined) flags.push('TIME_TAMPER');

    const now = Date.now();
    let punchInAt = new Date(now);
    if (input.offline) {
      if (input.recordedAt <= now + 2 * 60000 && input.recordedAt >= now - OFFLINE_WINDOW_MS) {
        punchInAt = new Date(Math.min(input.recordedAt, now));
        flags.push('OFFLINE_PUNCH');
      }
    }
    const zone = await this.fences.allowedCheck(who.companyId, c.lat, c.lng);
    if ((zone.configured && !zone.inside) || zone.restricted) flags.push('OUTSIDE_ZONE');

    let selfieId: string | null = null;
    if (selfie?.length) {
      if (cfg.selfieRequiredOnPunchIn || this.files.configured) selfieId = await this.files.uploadImage(who.companyId, 'selfies', selfie, LIMITS.maxSelfieBytes);
      else flags.push('NO_SELFIE');
    } else if (cfg.selfieRequiredOnPunchIn) {
      if (!this.files.configured) throw new AppError('STORAGE_UNAVAILABLE', 'Photo storage is not configured on the server. Your punch-in is saved on the phone and will be sent later.');
      throw new AppError('VALIDATION_FAILED', 'A selfie is required to punch in', 400, [{ field: 'selfie', code: 'required', message: 'Attach the selfie as a JPEG file part named selfie' }]);
    } else flags.push('NO_SELFIE');

    let id: number;
    try {
      const r = await this.db.exec(
        `INSERT INTO work_sessions (company_id, employee_id, device_id, client_session_id, punch_in_at, punch_in_received_at, punch_in_lat, punch_in_lng, punch_in_accuracy_m,
          punch_in_selfie_id, punch_in_flags, offline_punch_in, flags, last_point_at) VALUES (?,?,?,?,?,NOW(3),?,?,?,?,?,?,?,NULL)`,
        [who.companyId, who.id, who.deviceId, input.clientSessionId, punchInAt, c.lat, c.lng, input.accuracyM ?? null, selfieId, JSON.stringify(flags), flags.includes('OFFLINE_PUNCH') ? 1 : 0, JSON.stringify(flags.includes('TIME_TAMPER') ? ['TIME_TAMPER'] : [])],
      );
      id = r.insertId;
    } catch (e) {
      if (selfieId) await this.files.delete(selfieId);
      if (isDupError(e)) {
        const again = await this.sessions.byClientId(who.companyId, input.clientSessionId);
        if (again && Number(again.employee_id) === who.id) return { session: this.sessions.view(again), replayed: true };
        throw new AppError('ALREADY_ON_DUTY', 'You are already punched in');
      }
      throw e;
    }

    if (flags.includes('OUTSIDE_ZONE')) {
      await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId: id, type: 'PUNCH_OUTSIDE_ZONE', severity: 'WARNING', message: 'Punched in outside the allowed area', dedupeKey: `ZONE_IN:${id}` });
    }
    if (flags.some((f) => ['ROOTED', 'EMULATOR', 'DEV_OPTIONS'].includes(f))) {
      const risky = flags.filter((f) => ['ROOTED', 'EMULATOR', 'DEV_OPTIONS'].includes(f));
      await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId: id, type: 'RISKY_DEVICE', severity: 'WARNING', message: 'Punch-in from a risky phone: ' + risky.join(', ').toLowerCase(), dedupeKey: `RISKY_DEVICE:${who.id}:${risky.join(',')}` });
    }
    await this.alerts.resolveByKeys(who.companyId, [`NO_PUNCH_IN:${who.id}:${new Date(istDayStart()).toISOString().slice(0, 10)}`], 'Punched in');
    if (ds) await this.db.exec('UPDATE devices SET last_seen_at = NOW(3), last_state = ? WHERE employee_id = ? AND is_active = 1', [JSON.stringify(ds), who.id]);
    const state = await this.live.patch(who.companyId, who.id, {
      sessionId: String(id), status: 'ON_DUTY_STOPPED', lat: c.lat, lng: c.lng, accuracyM: input.accuracyM ?? null, speedMps: null, isMock: false, gpsEnabled: true,
      lastPointAt: new Date().toISOString(), lastRecordedAt: punchInAt.toISOString(), batteryPct: ds?.batteryPct ?? null,
    });
    this.hub.emit(who.companyId, who.id, 'employee.status', { employeeId: String(who.id), status: state.status, since: state.since });
    this.hub.emit(who.companyId, who.id, 'employee.location', { employeeId: String(who.id), lat: c.lat, lng: c.lng, accuracyM: input.accuracyM ?? null, speedMps: null, bearing: null, recordedAt: punchInAt.toISOString(), batteryPct: ds?.batteryPct ?? null, isMock: false, status: state.status });
    await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'attendance.punch_in', entity: 'session', entityId: id, after: { flags }, ...ctx.meta });
    const row = (await this.sessions.byId(who.companyId, id)) as SessionRow;
    return { session: this.sessions.view(row), replayed: false, config: await this.settings.mobileConfig(who.companyId) };
  }

  async punchOut(who: EmployeePrincipal, input: PunchOutInput, selfie: Buffer | undefined, ctx: { meta: ReqMeta }) {
    const s = await this.db.one<SessionRow>('SELECT * FROM work_sessions WHERE id = ? AND company_id = ? AND employee_id = ?', [Number(input.sessionId), who.companyId, who.id]);
    if (!s) throw notFound('Session');
    if (s.status !== 'OPEN') return { session: this.sessions.view(s), replayed: true };
    if (input.reason === 'MANUAL') {
      const open = await this.visits.openVisit(who.companyId, who.id);
      if (open) throw new AppError('VISIT_OPEN', `Check out of ${open.business_name ?? open.client_name ?? 'your current visit'} before punching out`, 409, [{ field: 'visit', code: 'open', message: String(open.id) }]);
    }
    const cfg = await this.settings.get(who.companyId);
    let selfieId: string | null = null;
    if (selfie?.length) selfieId = await this.files.uploadImage(who.companyId, 'selfies', selfie, LIMITS.maxSelfieBytes);
    else if (cfg.selfieRequiredOnPunchOut) {
      if (!this.files.configured) throw new AppError('STORAGE_UNAVAILABLE', 'Photo storage is not configured on the server');
      throw new AppError('VALIDATION_FAILED', 'A selfie is required to punch out', 400, [{ field: 'selfie', code: 'required', message: 'Attach the selfie' }]);
    }
    const c = input.lat !== undefined && input.lng !== undefined ? validCoord(input.lat, input.lng) : null;
    const now = Date.now();
    const inAt = new Date(s.punch_in_at).getTime();
    let outAt = new Date(now);
    if (input.offline && input.recordedAt && input.recordedAt > inAt && input.recordedAt <= now + 2 * 60000 && input.recordedAt >= now - OFFLINE_WINDOW_MS) outAt = new Date(Math.min(input.recordedAt, now));
    const r = await this.db.exec(
      "UPDATE work_sessions SET status = 'CLOSED', punch_out_at = ?, punch_out_lat = ?, punch_out_lng = ?, punch_out_accuracy_m = ?, punch_out_selfie_id = ?, punch_out_reason = ? WHERE id = ? AND status = 'OPEN'",
      [outAt, c?.lat ?? null, c?.lng ?? null, input.accuracyM ?? null, selfieId, input.reason, s.id],
    );
    if (r.affectedRows !== 1) {
      if (selfieId) await this.files.delete(selfieId);
      return { session: this.sessions.view((await this.sessions.byId(who.companyId, s.id)) as SessionRow), replayed: true };
    }
    if (c) {
      const zone = await this.fences.allowedCheck(who.companyId, c.lat, c.lng);
      if ((zone.configured && !zone.inside) || zone.restricted) {
        await this.sessions.addFlags(s.id, ['OUTSIDE_ZONE']);
        await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId: s.id, type: 'PUNCH_OUTSIDE_ZONE', severity: 'WARNING', message: 'Punched out outside the allowed area', dedupeKey: `ZONE_OUT:${s.id}` });
      }
    }
    await this.afterClose(who.companyId, who.id, Number(s.id));
    await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'attendance.punch_out', entity: 'session', entityId: s.id, after: { reason: input.reason }, ...ctx.meta });
    return { session: this.sessions.view((await this.sessions.byId(who.companyId, s.id)) as SessionRow), replayed: false };
  }

  async afterClose(companyId: number, employeeId: number, sessionId: number) {
    const closedAt = await this.db.one<{ punch_out_at: Date | null }>('SELECT punch_out_at FROM work_sessions WHERE id = ?', [sessionId]);
    await this.visits.autoClose(companyId, employeeId, closedAt?.punch_out_at ? new Date(closedAt.punch_out_at) : new Date()).catch((e: Error) => this.log.warn('Closing open visits failed: ' + e.message));
    await this.processor.processNow(sessionId).catch((e: Error) => this.log.warn('Final processing failed: ' + e.message));
    const own = (prefix: string) => this.alerts.openKeys(companyId, prefix).then((keys) => keys.filter((k) => k === prefix || k.startsWith(prefix + ':')));
    await this.alerts.resolveByKeys(companyId, [...(await own('NO_SIGNAL:' + sessionId)), ...(await own('GPS_OFF:' + sessionId))], 'Session closed');
    const state = await this.live.patch(companyId, employeeId, { status: 'OFF_DUTY', sessionId: null, speedMps: null });
    this.hub.emit(companyId, employeeId, 'employee.status', { employeeId: String(employeeId), status: 'OFF_DUTY', since: state.since });
  }

  async forceClose(who: AdminPrincipal, sessionId: number, meta: ReqMeta) {
    const scope = scopeClause(who, 'e');
    const s = await this.db.one<SessionRow>(`SELECT s.* FROM work_sessions s JOIN employees e ON e.id = s.employee_id WHERE s.id = ? AND s.company_id = ? AND ${scope.sql}`, [sessionId, who.companyId, ...scope.params]);
    if (!s) throw notFound('Session');
    if (s.status !== 'OPEN') throw new AppError('SESSION_NOT_OPEN', 'This session is already closed');
    await this.db.exec("UPDATE work_sessions SET status = 'FORCE_CLOSED', punch_out_at = NOW(3), punch_out_reason = 'FORCE' WHERE id = ? AND status = 'OPEN'", [sessionId]);
    await this.afterClose(who.companyId, Number(s.employee_id), sessionId);
    const push = await this.push.toEmployee(Number(s.employee_id), 'FORCE_PUNCH_OUT', { sessionId: String(sessionId) });
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'attendance.force_close', entity: 'session', entityId: sessionId, ...meta });
    return { session: this.sessions.view((await this.sessions.byId(who.companyId, sessionId)) as SessionRow), push };
  }

  async today(who: EmployeePrincipal) {
    const rows = await this.sessions.forEmployee(who.companyId, who.id, istDayStart(), new Date(Date.now() + 60000));
    const visits = await this.db.one<{ c: number }>('SELECT COUNT(*) AS c FROM visits WHERE company_id = ? AND employee_id = ? AND check_in_at >= ?', [who.companyId, who.id, istDayStart()]);
    const openVisit = await this.visits.openVisit(who.companyId, who.id);
    const sessions = rows.map((r) => this.sessions.view(r));
    return {
      date: new Date(istDayStart().getTime() + 5.5 * 3600000).toISOString().slice(0, 10),
      openSession: sessions.find((s) => s.status === 'OPEN') ?? null,
      sessions,
      totalDistanceM: sessions.reduce((a, s) => a + s.totalDistanceM, 0),
      visits: Number(visits?.c ?? 0),
      openVisit: openVisit ? this.visits.view(openVisit) : null,
    };
  }

  async history(who: EmployeePrincipal, from: Date, to: Date) {
    return (await this.sessions.forEmployee(who.companyId, who.id, from, to)).map((r) => this.sessions.view(r));
  }

  async assertCanSee(who: AdminPrincipal, employeeId: number) {
    const scope = scopeClause(who, 'e');
    const e = await this.db.one(`SELECT e.id FROM employees e WHERE e.id = ? AND e.company_id = ? AND ${scope.sql}`, [employeeId, who.companyId, ...scope.params]);
    if (!e) throw notFound('Employee');
  }

  async employeeSessions(who: AdminPrincipal, employeeId: number, from: Date, to: Date) {
    await this.assertCanSee(who, employeeId);
    return (await this.sessions.forEmployee(who.companyId, employeeId, from, to)).map((r) => this.sessions.view(r));
  }

  async sessionForAdmin(who: AdminPrincipal, id: number): Promise<SessionRow> {
    const s = await this.sessions.byId(who.companyId, id);
    if (!s) throw notFound('Session');
    await this.assertCanSee(who, Number(s.employee_id));
    return s;
  }

  async detail(who: AdminPrincipal, id: number) {
    const s = await this.sessionForAdmin(who, id);
    const device = await this.db.one<{ manufacturer: string | null; model: string | null; app_version: string | null; last_state: unknown }>(
      'SELECT manufacturer, model, app_version, last_state FROM devices WHERE company_id = ? AND employee_id = ? AND device_id = ? ORDER BY id DESC LIMIT 1',
      [who.companyId, s.employee_id, s.device_id ?? ''],
    );
    const flagged = await this.db.one<{ mock: number; low: number; jump: number; tamper: number; offline: number }>(
      `SELECT SUM(flags & ?) > 0 AS mock, SUM((flags & ?) > 0) AS low, SUM((flags & ?) > 0) AS jump, SUM((flags & ?) > 0) AS tamper, SUM((flags & ?) > 0) AS offline
       FROM location_points WHERE session_id = ?`,
      [POINT_FLAGS.MOCK, POINT_FLAGS.LOW_ACCURACY, POINT_FLAGS.JUMP, POINT_FLAGS.TIME_TAMPER, POINT_FLAGS.OFFLINE_SYNC, id],
    );
    const fileKey = (pid: string | null) => (pid ? encodeURIComponent(pid) : null);
    return {
      ...this.sessions.view(s),
      punchInSelfieKey: fileKey(s.punch_in_selfie_id),
      punchOutSelfieKey: fileKey(s.punch_out_selfie_id),
      device: device ? { manufacturer: device.manufacturer, model: device.model, appVersion: device.app_version, lastState: parseJson(device.last_state, null) } : null,
      pointFlags: { mock: Number(flagged?.mock ?? 0), lowAccuracy: Number(flagged?.low ?? 0), jump: Number(flagged?.jump ?? 0), timeTamper: Number(flagged?.tamper ?? 0), offlineSync: Number(flagged?.offline ?? 0) },
    };
  }

  async route(who: AdminPrincipal, id: number, simplified: boolean, cursor?: string, limit = 1000) {
    const s = await this.sessionForAdmin(who, id);
    if (simplified) {
      let segs = await this.db.q<{ seq: number; kind: string; started_at: Date; ended_at: Date; distance_m: number; duration_s: number; polyline: string }>(
        'SELECT seq, kind, started_at, ended_at, distance_m, duration_s, polyline FROM route_segments WHERE session_id = ? ORDER BY seq',
        [id],
      );
      if (!segs.length && s.point_count > 0) {
        await this.processor.processNow(id);
        segs = await this.db.q('SELECT seq, kind, started_at, ended_at, distance_m, duration_s, polyline FROM route_segments WHERE session_id = ? ORDER BY seq', [id]);
      }
      const keyPoints = await this.db.q<{ id: number; lat: number; lng: number; recorded_at: Date; flags: number }>(
        'SELECT id, lat, lng, recorded_at, flags FROM location_points WHERE session_id = ? AND (flags & ?) <> 0 ORDER BY recorded_at LIMIT 500',
        [id, POINT_FLAGS.MOCK | POINT_FLAGS.JUMP | POINT_FLAGS.TIME_TAMPER],
      );
      return {
        sessionId: String(id),
        encoding: 'google-polyline-5',
        start: { lat: s.punch_in_lat, lng: s.punch_in_lng, at: iso(s.punch_in_at) },
        end: s.punch_out_at ? { lat: s.punch_out_lat, lng: s.punch_out_lng, at: iso(s.punch_out_at) } : null,
        segments: segs.map((g) => ({ seq: g.seq, kind: g.kind, estimated: g.kind === 'GAP', startedAt: iso(g.started_at), endedAt: iso(g.ended_at), distanceM: g.distance_m, durationS: g.duration_s, polyline: g.polyline })),
        flaggedPoints: keyPoints.map((p) => ({ id: String(p.id), lat: p.lat, lng: p.lng, at: iso(p.recorded_at), flags: p.flags })),
        totalDistanceM: s.total_distance_m,
        estimatedDistanceM: s.estimated_distance_m,
      };
    }
    const after = cursor ? Number(Buffer.from(cursor, 'base64url').toString()) : 0;
    const rows = await this.db.q<{ id: number; lat: number; lng: number; accuracy_m: number | null; speed_mps: number | null; bearing: number | null; recorded_at: Date; received_at: Date; flags: number; used_for_distance: number; battery_pct: number | null }>(
      'SELECT id, lat, lng, accuracy_m, speed_mps, bearing, recorded_at, received_at, flags, used_for_distance, battery_pct FROM location_points WHERE session_id = ? AND recorded_at >= ? ORDER BY recorded_at, id LIMIT ?',
      [id, new Date(after), limit + 1],
    );
    const items = rows.slice(0, limit).map((p) => ({
      id: String(p.id), lat: p.lat, lng: p.lng, accuracyM: p.accuracy_m, speedMps: p.speed_mps, bearing: p.bearing, recordedAt: iso(p.recorded_at), receivedAt: iso(p.received_at),
      flags: p.flags, usedForDistance: !!p.used_for_distance, batteryPct: p.battery_pct,
    }));
    const next = rows.length > limit ? Buffer.from(String(new Date(rows[limit].recorded_at).getTime())).toString('base64url') : null;
    return { items, nextCursor: next };
  }

  async timeline(who: AdminPrincipal, id: number) {
    const s = await this.sessionForAdmin(who, id);
    const items: Array<{ kind: string; at: string | null; endAt?: string | null; data: Record<string, unknown> }> = [];
    items.push({ kind: 'PUNCH_IN', at: iso(s.punch_in_at), data: { lat: s.punch_in_lat, lng: s.punch_in_lng, selfieKey: s.punch_in_selfie_id ? encodeURIComponent(s.punch_in_selfie_id) : null, flags: parseJson(s.punch_in_flags, []) } });
    const gaps = await this.db.q<{ started_at: Date; ended_at: Date; distance_m: number; duration_s: number }>("SELECT started_at, ended_at, distance_m, duration_s FROM route_segments WHERE session_id = ? AND kind = 'GAP' ORDER BY seq", [id]);
    const events = await this.db.q<{ type: string; occurred_at: Date; payload: unknown }>('SELECT type, occurred_at, payload FROM device_events WHERE company_id = ? AND employee_id = ? AND occurred_at BETWEEN ? AND ? ORDER BY occurred_at LIMIT 500', [
      who.companyId, s.employee_id, new Date(new Date(s.punch_in_at).getTime() - 120000), s.punch_out_at ? new Date(new Date(s.punch_out_at).getTime() + 120000) : new Date(),
    ]);
    for (const g of gaps) {
      const near = events.filter((e) => new Date(e.occurred_at) >= new Date(new Date(g.started_at).getTime() - 120000) && new Date(e.occurred_at) <= new Date(g.ended_at)).map((e) => e.type);
      const cause = near.includes('GPS_OFF') ? 'GPS_OFF' : near.includes('AIRPLANE_ON') ? 'AIRPLANE_MODE' : near.includes('SERVICE_KILLED') ? 'SERVICE_KILLED' : near.includes('REBOOT') || near.includes('SHUTDOWN') ? 'REBOOT' : near.includes('NETWORK_LOST') ? 'NO_NETWORK' : near.includes('PERMISSION_REVOKED') ? 'PERMISSION_REVOKED' : 'UNKNOWN';
      items.push({ kind: 'GAP', at: iso(g.started_at), endAt: iso(g.ended_at), data: { estimatedDistanceM: g.distance_m, durationS: g.duration_s, cause } });
    }
    for (const e of events) items.push({ kind: 'EVENT', at: iso(e.occurred_at), data: { type: e.type, payload: parseJson(e.payload, {}) } });
    const stops = await this.db.q<{ id: number; center_lat: number; center_lng: number; arrived_at: Date; departed_at: Date | null; duration_s: number; address: string | null }>('SELECT * FROM stops WHERE session_id = ? ORDER BY arrived_at', [id]);
    for (const st of stops) items.push({ kind: 'STOP', at: iso(st.arrived_at), endAt: iso(st.departed_at), data: { id: String(st.id), lat: st.center_lat, lng: st.center_lng, durationS: st.duration_s, address: st.address } });
    const visits = await this.db.q<{ id: number; client_name: string | null; business_name: string | null; business_mobile: string | null; business_address: string | null; business_city: string | null; check_in_at: Date; check_out_at: Date | null; outcome: string | null; result: string | null; purpose: string | null; follow_up_date: Date | string | null; note: string | null; check_in_lat: number; check_in_lng: number; check_out_lat: number | null; check_out_lng: number | null; check_in_address: string | null; photo_ids: unknown; flags: unknown }>(
      'SELECT v.*, c.name AS client_name, b.name AS business_name, b.mobile AS business_mobile, b.address AS business_address, b.city AS business_city FROM visits v LEFT JOIN clients c ON c.id = v.client_id LEFT JOIN businesses b ON b.id = v.business_id WHERE v.session_id = ? ORDER BY v.check_in_at',
      [id],
    );
    for (const v of visits) {
      const photos = parseJson<string[]>(v.photo_ids, []);
      items.push({
        kind: 'VISIT', at: iso(v.check_in_at), endAt: iso(v.check_out_at),
        data: {
          id: String(v.id), client: v.business_name ?? v.client_name ?? 'Visit', mobile: v.business_mobile, shopAddress: fullAddress(v.business_address, v.business_city), outcome: v.result ?? v.outcome, result: v.result, purpose: v.purpose,
          followUpDate: v.follow_up_date ? String(v.follow_up_date instanceof Date ? v.follow_up_date.toISOString() : v.follow_up_date).slice(0, 10) : null, remarks: v.note,
          lat: v.check_in_lat, lng: v.check_in_lng, outLat: v.check_out_lat, outLng: v.check_out_lng, address: v.check_in_address,
          durationS: v.check_out_at ? Math.round((new Date(v.check_out_at).getTime() - new Date(v.check_in_at).getTime()) / 1000) : null,
          photoKey: photos[0] ? encodeURIComponent(photos[0]) : null, flags: parseJson(v.flags, []),
        },
      });
    }
    if (s.punch_out_at) items.push({ kind: 'PUNCH_OUT', at: iso(s.punch_out_at), data: { lat: s.punch_out_lat, lng: s.punch_out_lng, reason: s.punch_out_reason, selfieKey: s.punch_out_selfie_id ? encodeURIComponent(s.punch_out_selfie_id) : null } });
    items.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return { sessionId: String(id), items };
  }

  async recordConsent(who: EmployeePrincipal, version: string, acceptedAt: Date, meta: ReqMeta) {
    const cfg = await this.settings.get(who.companyId);
    if (version !== cfg.consentVersion) throw new AppError('VALIDATION_FAILED', `The current notice version is ${cfg.consentVersion}`, 400, [{ field: 'consentVersion', code: 'stale', message: 'Outdated notice version' }]);
    await this.db.exec('INSERT IGNORE INTO consents (company_id, employee_id, version, accepted_at, ip, device_id) VALUES (?,?,?,?,?,?)', [who.companyId, who.id, version, acceptedAt, meta.ip, who.deviceId]);
    await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'consent.accept', entity: 'consent', entityId: version, ...meta });
    return { recorded: true, consentVersion: version };
  }
}
