import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { DEVICE_EVENT_TYPES, POINT_FLAGS, PointRejectCode } from '@fieldtrack/shared';
import { DbService, Param } from '../db/db.service';
import { AppError } from '../common/errors';
import { haversine, validCoord } from '../common/geo';
import type { EmployeePrincipal } from '../auth/auth.types';
import { SettingsService } from '../settings/settings.service';
import { LiveService, LiveState } from '../live/live.service';
import { WsHub } from '../live/ws.hub';
import { AlertsService } from '../alerts/alerts.service';
import { RateLimiter } from '../infra/rate-limiter.service';
import { SessionRow, SessionsRepository } from '../attendance/sessions.repository';
import { SessionProcessor } from './session-processor.service';
import { EventBatchDto, HeartbeatDto, LocationBatchDto, PointDto } from './tracking.dto';

const SESSION_SLACK_MS = 2 * 60 * 1000;
const FUTURE_LIMIT_MS = 2 * 60 * 1000;
const MAX_AGE_MS = 7 * 86400000;
const LATE_SYNC_MS = 24 * 3600000;
const JUMP_KMH = 150;
const TAMPER_DIFF_S = 60;
const OFFLINE_SYNC_MS = 5 * 60 * 1000;
const MOVING_MPS = 1;

interface Prev {
  lat: number;
  lng: number;
  t: number;
  ern: number | null;
}

export interface BatchResult {
  accepted: string[];
  duplicates: string[];
  rejected: Array<{ id: string; code: PointRejectCode }>;
}

@Injectable()
export class IngestionService {
  constructor(
    private readonly db: DbService,
    private readonly sessions: SessionsRepository,
    private readonly settings: SettingsService,
    private readonly live: LiveService,
    private readonly hub: WsHub,
    private readonly alerts: AlertsService,
    private readonly limiter: RateLimiter,
    private readonly processor: SessionProcessor,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async sessionFor(who: EmployeePrincipal, sessionId: number): Promise<SessionRow> {
    const s = await this.db.one<SessionRow>('SELECT * FROM work_sessions WHERE id = ? AND company_id = ? AND employee_id = ?', [sessionId, who.companyId, who.id]);
    if (!s) throw new AppError('SESSION_NOT_OPEN', 'This work session was not found for your account');
    if (s.status !== 'OPEN' && s.punch_out_at && Date.now() - new Date(s.punch_out_at).getTime() > LATE_SYNC_MS) {
      throw new AppError('SESSION_NOT_OPEN', 'This work session is closed');
    }
    return s;
  }

  async locations(who: EmployeePrincipal, dto: LocationBatchDto, skewMs?: number): Promise<BatchResult> {
    await this.limiter.enforce('batch:dev:' + who.deviceId, this.env.BATCH_LIMIT_PER_MIN, 60);
    const sessionId = Number(dto.sessionId);
    const s = await this.sessionFor(who, sessionId);
    const cfg = await this.settings.get(who.companyId);
    const now = Date.now();
    const lo = new Date(s.punch_in_at).getTime() - SESSION_SLACK_MS;
    const hi = s.punch_out_at ? new Date(s.punch_out_at).getTime() + SESSION_SLACK_MS : Infinity;
    const res: BatchResult = { accepted: [], duplicates: [], rejected: [] };
    const clean: Array<PointDto & { t: number; c: { lat: number; lng: number } }> = [];
    const seen = new Set<string>();
    for (const p of dto.points) {
      if (seen.has(p.clientPointId)) {
        res.duplicates.push(p.clientPointId);
        continue;
      }
      seen.add(p.clientPointId);
      if (p.sessionId && p.sessionId !== dto.sessionId) {
        res.rejected.push({ id: p.clientPointId, code: 'VALIDATION_FAILED' });
        continue;
      }
      const c = validCoord(p.lat, p.lng);
      const t = Number(p.recordedAt);
      if (!c) res.rejected.push({ id: p.clientPointId, code: 'INVALID_COORD' });
      else if (!Number.isFinite(t) || t <= 0) res.rejected.push({ id: p.clientPointId, code: 'VALIDATION_FAILED' });
      else if (t > now + FUTURE_LIMIT_MS) res.rejected.push({ id: p.clientPointId, code: 'FUTURE_TIME' });
      else if (t < now - MAX_AGE_MS) res.rejected.push({ id: p.clientPointId, code: 'TOO_OLD' });
      else if (t < lo || t > hi) res.rejected.push({ id: p.clientPointId, code: 'OUT_OF_SESSION' });
      else clean.push({ ...p, t, c });
    }
    if (!clean.length) return res;

    const dupRows = await this.db.q<{ client_point_id: string }>('SELECT client_point_id FROM location_points WHERE company_id = ? AND session_id = ? AND client_point_id IN (?)', [
      who.companyId, sessionId, clean.map((p) => p.clientPointId),
    ]);
    const dupSet = new Set(dupRows.map((r) => r.client_point_id));
    const fresh = clean.filter((p) => !dupSet.has(p.clientPointId)).sort((a, b) => a.t - b.t);
    clean.forEach((p) => dupSet.has(p.clientPointId) && res.duplicates.push(p.clientPointId));
    if (!fresh.length) return res;

    const lastStored = await this.db.one<{ lat: number; lng: number; recorded_at: Date; elapsed_realtime_ns: number | null }>(
      'SELECT lat, lng, recorded_at, elapsed_realtime_ns FROM location_points WHERE session_id = ? AND (flags & ?) = 0 ORDER BY recorded_at DESC LIMIT 1',
      [sessionId, POINT_FLAGS.MOCK | POINT_FLAGS.JUMP],
    );
    const latestT = lastStored ? new Date(lastStored.recorded_at).getTime() : 0;
    let prev: Prev | null = lastStored ? { lat: Number(lastStored.lat), lng: Number(lastStored.lng), t: latestT, ern: lastStored.elapsed_realtime_ns === null ? null : Number(lastStored.elapsed_realtime_ns) } : null;
    let outOfOrder = false;
    let mockCount = 0;
    let tamper = false;
    const receivedAt = new Date();
    const rows: Param[][] = [];
    for (const p of fresh) {
      let flags = 0;
      if (p.isMock) flags |= POINT_FLAGS.MOCK;
      if (p.accuracyM !== undefined && p.accuracyM !== null && p.accuracyM > cfg.maxAccuracyM) flags |= POINT_FLAGS.LOW_ACCURACY;
      if (now - p.t > OFFLINE_SYNC_MS) flags |= POINT_FLAGS.OFFLINE_SYNC;
      if (latestT && p.t < latestT) {
        flags |= POINT_FLAGS.OUT_OF_ORDER;
        outOfOrder = true;
      }
      const ern = p.elapsedRealtimeNanos ?? null;
      if (prev && !p.isMock && p.t > prev.t) {
        const kmh = (haversine(prev.lat, prev.lng, p.c.lat, p.c.lng) / ((p.t - prev.t) / 1000)) * 3.6;
        if (kmh > JUMP_KMH) flags |= POINT_FLAGS.JUMP;
      }
      if (prev && ern !== null && prev.ern !== null && ern > prev.ern) {
        const wallS = (p.t - prev.t) / 1000;
        const monoS = (ern - prev.ern) / 1e9;
        if (Math.abs(wallS - monoS) > TAMPER_DIFF_S) {
          flags |= POINT_FLAGS.TIME_TAMPER;
          tamper = true;
        }
      }
      if (p.isMock) mockCount++;
      if (!(flags & (POINT_FLAGS.MOCK | POINT_FLAGS.JUMP)) && !(flags & POINT_FLAGS.OUT_OF_ORDER)) prev = { lat: p.c.lat, lng: p.c.lng, t: p.t, ern };
      rows.push([
        who.companyId, sessionId, who.id, p.clientPointId, new Date(p.t), receivedAt, p.c.lat, p.c.lng, p.accuracyM ?? null, p.speedMps ?? null,
        p.bearingDeg ?? p.bearing ?? null, p.altitudeM ?? null, p.provider ?? null, p.isMock ? 1 : 0, p.batteryPct === undefined || p.batteryPct === null ? null : Math.round(p.batteryPct),
        p.isCharging === undefined || p.isCharging === null ? null : p.isCharging ? 1 : 0, p.networkType ?? null, ern, flags,
      ]);
      res.accepted.push(p.clientPointId);
    }
    await this.db.exec(
      `INSERT IGNORE INTO location_points (company_id, session_id, employee_id, client_point_id, recorded_at, received_at, lat, lng, accuracy_m, speed_mps, bearing, altitude_m,
        provider, is_mock, battery_pct, is_charging, network_type, elapsed_realtime_ns, flags) VALUES ?`,
      [rows],
    );
    await this.db.exec('UPDATE work_sessions SET last_point_at = ?, point_count = point_count + ?, needs_recompute = needs_recompute OR ? WHERE id = ?', [receivedAt, rows.length, outOfOrder ? 1 : 0, sessionId]);

    const newest = fresh[fresh.length - 1];
    if (s.status === 'OPEN' && (!latestT || newest.t >= latestT)) await this.updateLive(who, sessionId, newest);
    if (mockCount) {
      await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId, type: 'MOCK_LOCATION', severity: 'CRITICAL', message: 'Fake GPS location reported by the phone', dedupeKey: 'MOCK:' + sessionId, data: { points: mockCount } });
      await this.sessions.addFlags(sessionId, ['MOCK']);
    }
    if (tamper || skewMs !== undefined) {
      await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId, type: 'TIME_TAMPER', severity: 'WARNING', message: 'Phone clock does not match elapsed time', dedupeKey: 'TIME_TAMPER:' + sessionId, data: { skewMs: skewMs ?? null } });
      await this.sessions.addFlags(sessionId, ['TIME_TAMPER']);
    }
    const lowBattery = newest.batteryPct !== undefined && newest.batteryPct !== null && newest.batteryPct <= 15 && !newest.isCharging;
    if (s.status === 'OPEN' && lowBattery) {
      await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId, type: 'LOW_BATTERY', severity: 'INFO', message: `Battery at ${Math.round(newest.batteryPct as number)}%`, dedupeKey: 'LOW_BATTERY:' + sessionId });
    }
    await this.alerts.resolveByKeys(who.companyId, ['NO_SIGNAL:' + sessionId]);
    this.processor.schedule(sessionId);
    return res;
  }

  private async updateLive(who: EmployeePrincipal, sessionId: number, p: PointDto & { t: number; c: { lat: number; lng: number } }) {
    const prev = await this.live.get(who.companyId, who.id);
    let speed = p.speedMps ?? null;
    if (speed === null && prev?.lat !== null && prev?.lat !== undefined && prev.lng !== null && prev.lastRecordedAt) {
      const dt = (p.t - new Date(prev.lastRecordedAt).getTime()) / 1000;
      if (dt > 0) speed = haversine(prev.lat, prev.lng, p.c.lat, p.c.lng) / dt;
    }
    const nowIso = new Date().toISOString();
    const moving = speed !== null && speed > MOVING_MPS;
    const lastMovingAt = moving ? nowIso : prev?.lastMovingAt ?? null;
    const recentlyMoving = lastMovingAt !== null && Date.now() - new Date(lastMovingAt).getTime() < 3 * 60000;
    const status: LiveState['status'] = prev?.status === 'GPS_OFF' && !p.isMock ? 'ON_DUTY_STOPPED' : recentlyMoving ? 'ON_DUTY_MOVING' : 'ON_DUTY_STOPPED';
    const next = await this.live.patch(who.companyId, who.id, {
      sessionId: String(sessionId), status: status, lat: p.c.lat, lng: p.c.lng, accuracyM: p.accuracyM ?? null, speedMps: speed, bearing: p.bearingDeg ?? p.bearing ?? null,
      batteryPct: p.batteryPct ?? prev?.batteryPct ?? null, isMock: !!p.isMock, gpsEnabled: true, lastPointAt: nowIso, lastRecordedAt: new Date(p.t).toISOString(), lastMovingAt,
    });
    this.hub.emit(who.companyId, who.id, 'employee.location', {
      employeeId: String(who.id), lat: next.lat, lng: next.lng, accuracyM: next.accuracyM, speedMps: next.speedMps, bearing: next.bearing,
      recordedAt: next.lastRecordedAt, batteryPct: next.batteryPct, isMock: next.isMock, status: next.status,
    });
    if (!prev || prev.status !== next.status) this.hub.emit(who.companyId, who.id, 'employee.status', { employeeId: String(who.id), status: next.status, since: next.since });
  }

  async events(who: EmployeePrincipal, dto: EventBatchDto): Promise<BatchResult> {
    const now = Date.now();
    const res: BatchResult = { accepted: [], duplicates: [], rejected: [] };
    const sessionIds = [...new Set(dto.events.map((e) => e.sessionId).filter((x): x is string => !!x))].map(Number);
    const owned = sessionIds.length
      ? new Set((await this.db.q<{ id: number }>('SELECT id FROM work_sessions WHERE company_id = ? AND employee_id = ? AND id IN (?)', [who.companyId, who.id, sessionIds])).map((r) => Number(r.id)))
      : new Set<number>();
    const clean: Array<{ e: EventBatchDto['events'][number]; t: number; sessionId: number | null }> = [];
    const seen = new Set<string>();
    for (const e of dto.events) {
      if (seen.has(e.clientEventId)) {
        res.duplicates.push(e.clientEventId);
        continue;
      }
      seen.add(e.clientEventId);
      const t = Number(e.occurredAt);
      const sessionId = e.sessionId ? Number(e.sessionId) : null;
      if (!DEVICE_EVENT_TYPES.includes(e.type)) res.rejected.push({ id: e.clientEventId, code: 'VALIDATION_FAILED' });
      else if (t > now + FUTURE_LIMIT_MS) res.rejected.push({ id: e.clientEventId, code: 'FUTURE_TIME' });
      else if (t < now - MAX_AGE_MS) res.rejected.push({ id: e.clientEventId, code: 'TOO_OLD' });
      else if (sessionId !== null && !owned.has(sessionId)) res.rejected.push({ id: e.clientEventId, code: 'OUT_OF_SESSION' });
      else clean.push({ e, t, sessionId });
    }
    if (!clean.length) return res;
    const dups = new Set(
      (await this.db.q<{ client_event_id: string }>('SELECT client_event_id FROM device_events WHERE company_id = ? AND employee_id = ? AND client_event_id IN (?)', [who.companyId, who.id, clean.map((c) => c.e.clientEventId)])).map((r) => r.client_event_id),
    );
    const fresh = clean.filter((c) => !dups.has(c.e.clientEventId)).sort((a, b) => a.t - b.t);
    clean.forEach((c) => dups.has(c.e.clientEventId) && res.duplicates.push(c.e.clientEventId));
    if (!fresh.length) return res;
    const receivedAt = new Date();
    await this.db.exec('INSERT IGNORE INTO device_events (company_id, employee_id, session_id, client_event_id, type, payload, occurred_at, received_at, elapsed_realtime_ns) VALUES ?', [
      fresh.map((c) => [who.companyId, who.id, c.sessionId, c.e.clientEventId, c.e.type, JSON.stringify(c.e.payload ?? {}), new Date(c.t), receivedAt, c.e.elapsedRealtimeNanos ?? null]),
    ]);
    fresh.forEach((c) => res.accepted.push(c.e.clientEventId));
    const open = await this.sessions.open(who.companyId, who.id);
    for (const c of fresh) await this.applyEvent(who, c.e.type, c.sessionId ?? (open ? Number(open.id) : null), c.e.payload ?? {}, !!open);
    const last = fresh[fresh.length - 1];
    await this.live.patch(who.companyId, who.id, { lastEvent: last.e.type });
    return res;
  }

  private async applyEvent(who: EmployeePrincipal, type: string, sessionId: number | null, payload: Record<string, unknown>, onDuty: boolean) {
    const c = who.companyId;
    const sKey = sessionId ?? 'none';
    switch (type) {
      case 'GPS_OFF':
        if (!onDuty) return;
        await this.alerts.raise({ companyId: c, employeeId: who.id, sessionId, type: 'GPS_OFF', severity: 'CRITICAL', message: 'Location (GPS) was turned off while on duty', dedupeKey: `GPS_OFF:${sKey}` });
        await this.setStatus(who, 'GPS_OFF', { gpsEnabled: false });
        return;
      case 'GPS_ON':
        await this.alerts.resolveByKeys(c, [`GPS_OFF:${sKey}`], 'GPS turned back on');
        if (onDuty) await this.setStatus(who, 'ON_DUTY_STOPPED', { gpsEnabled: true });
        return;
      case 'PERMISSION_REVOKED':
        await this.alerts.raise({ companyId: c, employeeId: who.id, sessionId, type: 'PERMISSION_REVOKED', severity: 'CRITICAL', message: 'Location permission was revoked', dedupeKey: `PERMISSION:${who.id}`, data: payload });
        return;
      case 'PERMISSION_RESTORED':
        await this.alerts.resolveByKeys(c, [`PERMISSION:${who.id}`], 'Permission restored');
        return;
      case 'MOCK_DETECTED':
        await this.alerts.raise({ companyId: c, employeeId: who.id, sessionId, type: 'MOCK_LOCATION', severity: 'CRITICAL', message: 'Fake GPS app detected on the phone', dedupeKey: `MOCK:${sKey}`, data: payload });
        if (sessionId) await this.sessions.addFlags(sessionId, ['MOCK']);
        return;
      case 'TIME_TAMPER':
        await this.alerts.raise({ companyId: c, employeeId: who.id, sessionId, type: 'TIME_TAMPER', severity: 'WARNING', message: 'Phone time was changed manually', dedupeKey: `TIME_TAMPER:${sKey}`, data: payload });
        if (sessionId) await this.sessions.addFlags(sessionId, ['TIME_TAMPER']);
        return;
      case 'DEV_OPTIONS_ON':
        await this.alerts.raise({ companyId: c, employeeId: who.id, sessionId, type: 'RISKY_DEVICE', severity: 'WARNING', message: 'Developer options turned on', dedupeKey: `RISKY_DEVICE:${who.id}:devopts` });
        return;
      case 'LOW_BATTERY':
        if (onDuty) await this.alerts.raise({ companyId: c, employeeId: who.id, sessionId, type: 'LOW_BATTERY', severity: 'INFO', message: 'Phone battery is low', dedupeKey: `LOW_BATTERY:${sKey}`, data: payload });
        return;
      default:
        return;
    }
  }

  private async setStatus(who: EmployeePrincipal, status: LiveState['status'], extra: Partial<LiveState> = {}) {
    const prev = await this.live.get(who.companyId, who.id);
    const next = await this.live.patch(who.companyId, who.id, { status, ...extra });
    if (prev?.status !== status) this.hub.emit(who.companyId, who.id, 'employee.status', { employeeId: String(who.id), status, since: next.since });
  }

  async heartbeat(who: EmployeePrincipal, dto: HeartbeatDto, appVersion?: string) {
    const state = dto.deviceState ?? null;
    await this.db.exec('UPDATE devices SET last_seen_at = NOW(3), last_state = COALESCE(?, last_state), app_version = COALESCE(?, app_version) WHERE employee_id = ? AND is_active = 1', [
      state ? JSON.stringify({ ...state, pendingPoints: dto.pendingPoints ?? null }) : null, appVersion ?? null, who.id,
    ]);
    const open = await this.sessions.open(who.companyId, who.id);
    const patch: Partial<LiveState> = { lastHeartbeatAt: new Date().toISOString() };
    if (state?.batteryPct !== undefined) patch.batteryPct = state.batteryPct;
    if (state?.locationEnabled !== undefined) patch.gpsEnabled = state.locationEnabled;
    await this.live.patch(who.companyId, who.id, patch);
    if (open) {
      const sid = Number(open.id);
      await this.alerts.resolveByKeys(who.companyId, ['NO_SIGNAL:' + sid], 'Heartbeat received');
      if (state?.locationEnabled === false) {
        await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId: sid, type: 'GPS_OFF', severity: 'CRITICAL', message: 'Location (GPS) is off while on duty', dedupeKey: `GPS_OFF:${sid}` });
        await this.setStatus(who, 'GPS_OFF', { gpsEnabled: false });
      } else if (state?.locationEnabled === true) {
        await this.alerts.resolveByKeys(who.companyId, [`GPS_OFF:${sid}`], 'GPS is on');
        // The phone may never send GPS_ON (e.g. the tracking service restarted while GPS was off), so the heartbeat clears the status too.
        const cur = await this.live.get(who.companyId, who.id);
        if (cur?.status === 'GPS_OFF') await this.setStatus(who, 'ON_DUTY_STOPPED', { gpsEnabled: true });
      }
      if (state?.backgroundLocationGranted === false || state?.preciseLocationGranted === false) {
        await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId: sid, type: 'PERMISSION_REVOKED', severity: 'CRITICAL', message: 'Location permission is not fully granted', dedupeKey: `PERMISSION:${who.id}` });
      } else if (state?.backgroundLocationGranted === true) {
        await this.alerts.resolveByKeys(who.companyId, [`PERMISSION:${who.id}`], 'Permission granted');
      }
      if (state?.batteryPct !== undefined && state.batteryPct <= 15 && !state.isCharging) {
        await this.alerts.raise({ companyId: who.companyId, employeeId: who.id, sessionId: sid, type: 'LOW_BATTERY', severity: 'INFO', message: `Battery at ${Math.round(state.batteryPct)}%`, dedupeKey: `LOW_BATTERY:${sid}` });
      }
    }
    return { ok: true, serverTime: new Date().toISOString(), sessionOpen: !!open, sessionId: open ? String(open.id) : null };
  }
}
