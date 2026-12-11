import { Injectable, Logger } from '@nestjs/common';
import type { LiveStatus } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { RedisService } from '../infra/redis.service';

export interface LiveState {
  employeeId: string;
  sessionId: string | null;
  status: LiveStatus;
  since: string;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  speedMps: number | null;
  bearing: number | null;
  batteryPct: number | null;
  isMock: boolean;
  gpsEnabled: boolean;
  lastPointAt: string | null;
  lastRecordedAt: string | null;
  lastHeartbeatAt: string | null;
  lastMovingAt: string | null;
  todayDistanceM: number;
  lastEvent: string | null;
  /** The business the employee is checked in at right now, if any. */
  currentVisit?: { id: string; businessName: string; since: string } | null;
  updatedAt: string;
}

export const emptyLive = (employeeId: number): LiveState => ({
  employeeId: String(employeeId),
  sessionId: null,
  status: 'OFF_DUTY',
  since: new Date().toISOString(),
  lat: null,
  lng: null,
  accuracyM: null,
  speedMps: null,
  bearing: null,
  batteryPct: null,
  isMock: false,
  gpsEnabled: true,
  lastPointAt: null,
  lastRecordedAt: null,
  lastHeartbeatAt: null,
  lastMovingAt: null,
  todayDistanceM: 0,
  lastEvent: null,
  updatedAt: new Date().toISOString(),
});

@Injectable()
export class LiveService {
  private readonly log = new Logger('Live');

  constructor(private readonly db: DbService, private readonly redis: RedisService) {}

  get mode() {
    return this.redis.mode;
  }

  private key(companyId: number, employeeId: number | string) {
    return `live:${companyId}:${employeeId}`;
  }

  async get(companyId: number, employeeId: number): Promise<LiveState | null> {
    const r = this.redis.available;
    if (r) {
      try {
        const v = await r.get(this.key(companyId, employeeId));
        if (v) return JSON.parse(v) as LiveState;
      } catch {
        /* database below */
      }
    }
    const row = await this.db.one<{ data: string }>('SELECT data FROM live_state WHERE company_id = ? AND employee_id = ?', [companyId, employeeId]);
    return row ? (JSON.parse(row.data) as LiveState) : null;
  }

  async patch(companyId: number, employeeId: number, patch: Partial<LiveState>): Promise<LiveState> {
    const prev = (await this.get(companyId, employeeId)) ?? emptyLive(employeeId);
    const next: LiveState = { ...prev, ...patch, employeeId: String(employeeId), updatedAt: new Date().toISOString() };
    if (patch.status && patch.status !== prev.status) next.since = new Date().toISOString();
    await this.set(companyId, next);
    return next;
  }

  async set(companyId: number, state: LiveState) {
    const json = JSON.stringify(state);
    const r = this.redis.available;
    if (r) {
      try {
        const multi = r.multi().set(this.key(companyId, state.employeeId), json, 'EX', 7 * 86400).sadd(`live:${companyId}:ids`, state.employeeId);
        if (state.lat !== null && state.lng !== null) multi.geoadd(`live:${companyId}:geo`, state.lng, state.lat, state.employeeId);
        await multi.exec();
        return;
      } catch (e) {
        this.log.warn('Redis write failed, using database: ' + (e as Error).message);
      }
    }
    await this.db.exec('INSERT INTO live_state (company_id, employee_id, data, updated_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)', [
      companyId,
      Number(state.employeeId),
      json,
      new Date(),
    ]);
  }

  async all(companyId: number): Promise<Map<string, LiveState>> {
    const out = new Map<string, LiveState>();
    const r = this.redis.available;
    if (r) {
      try {
        const ids = await r.smembers(`live:${companyId}:ids`);
        if (ids.length) {
          const vals = await r.mget(ids.map((i) => this.key(companyId, i)));
          vals.forEach((v) => {
            if (v) {
              const s = JSON.parse(v) as LiveState;
              out.set(s.employeeId, s);
            }
          });
        }
      } catch {
        /* merge database below */
      }
    }
    const rows = await this.db.q<{ data: string }>('SELECT data FROM live_state WHERE company_id = ?', [companyId]);
    for (const row of rows) {
      const s = JSON.parse(row.data) as LiveState;
      const cur = out.get(s.employeeId);
      if (!cur || cur.updatedAt < s.updatedAt) out.set(s.employeeId, s);
    }
    return out;
  }
}
