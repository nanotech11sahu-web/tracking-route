import { Injectable, Logger } from '@nestjs/common';
import { POINT_FLAGS } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { encodePolyline, simplify } from '../common/geo';
import { istDayStart } from '../common/time';
import { JobRunner } from '../jobs/job-runner';
import { LiveService } from '../live/live.service';
import { WsHub } from '../live/ws.hub';
import { AlertsService } from '../alerts/alerts.service';
import { computeDistance, TrackPoint } from './distance';
import { detectStops } from './stops';
import { haversine, boundingBox } from '../common/geo';
import { SettingsService } from '../settings/settings.service';
import { MapsService } from '../maps/maps.service';
import { GeofenceService } from '../attendance/geofence.service';

const JUMP_ALERT_THRESHOLD = 3;

@Injectable()
export class SessionProcessor {
  private readonly log = new Logger('SessionProcess');

  constructor(
    private readonly db: DbService,
    private readonly jobs: JobRunner,
    private readonly live: LiveService,
    private readonly hub: WsHub,
    private readonly alerts: AlertsService,
    private readonly settings: SettingsService,
    private readonly maps: MapsService,
    private readonly fences: GeofenceService,
  ) {}

  schedule(sessionId: number, delayMs = 1500) {
    this.jobs.debounce('session.process:' + sessionId, delayMs, () => this.process(sessionId));
  }

  async processNow(sessionId: number) {
    await this.jobs.runNow('session.process:' + sessionId, () => this.process(sessionId));
  }

  async process(sessionId: number) {
    const s = await this.db.one<{ id: number; company_id: number; employee_id: number; status: string; punch_in_at: Date }>('SELECT id, company_id, employee_id, status, punch_in_at FROM work_sessions WHERE id = ?', [sessionId]);
    if (!s) return;
    const rows = await this.db.q<{ id: number; lat: number; lng: number; accuracy_m: number | null; flags: number; recorded_at: Date }>(
      'SELECT id, lat, lng, accuracy_m, flags, recorded_at FROM location_points WHERE session_id = ? ORDER BY recorded_at, id',
      [sessionId],
    );
    const pts: TrackPoint[] = rows.map((r) => ({ id: Number(r.id), lat: Number(r.lat), lng: Number(r.lng), accuracyM: r.accuracy_m, flags: r.flags, t: new Date(r.recorded_at).getTime() }));
    const d = computeDistance(pts);
    const cfg = await this.settings.get(s.company_id);
    if (cfg.distanceMode === 'SNAPPED' && d.countedIds.length > 1) {
      const counted = new Set(d.countedIds);
      const snapped = await this.maps.snap(s.company_id, pts.filter((p) => counted.has(p.id)).map((p) => ({ lat: p.lat, lng: p.lng, t: p.t })));
      if (snapped && snapped.length > 1) {
        let m = 0;
        for (let i = 1; i < snapped.length; i++) m += haversine(snapped[i - 1].lat, snapped[i - 1].lng, snapped[i].lat, snapped[i].lng);
        d.distanceM = Math.round(m);
      }
    }
    const jumpCount = pts.filter((p) => p.flags & POINT_FLAGS.JUMP).length;
    const last = rows[rows.length - 1];
    await this.db.exec(
      'UPDATE work_sessions SET total_distance_m = ?, estimated_distance_m = ?, moving_time_s = ?, stopped_time_s = ?, gap_count = ?, jump_count = ?, point_count = ?, needs_recompute = 0 WHERE id = ?',
      [d.distanceM, d.estimatedM, d.movingTimeS, d.stoppedTimeS, d.gapCount, jumpCount, rows.length, sessionId],
    );
    if (pts.length) {
      const counted = new Set(d.countedIds);
      await this.db.exec('UPDATE location_points SET used_for_distance = 0 WHERE session_id = ? AND used_for_distance = 1', [sessionId]);
      if (counted.size) await this.db.exec('UPDATE location_points SET used_for_distance = 1 WHERE session_id = ? AND id IN (?)', [sessionId, [...counted]]);
    }
    await this.writeRoute(s.company_id, sessionId, d.segments);
    await this.writeStops(s.company_id, s.employee_id, sessionId, pts, cfg.stopRadiusM, cfg.minStopMinutes, s.status === 'OPEN');
    await this.flagVisitsWithoutStops(s.company_id, sessionId);
    if (jumpCount >= JUMP_ALERT_THRESHOLD) {
      await this.alerts.raise({
        companyId: s.company_id, employeeId: s.employee_id, sessionId, type: 'IMPOSSIBLE_JUMP', severity: 'WARNING',
        message: `${jumpCount} impossible location jumps (> 150 km/h) in this session`, dedupeKey: 'JUMP:' + sessionId, data: { jumpCount },
      });
    }
    const today = await this.db.one<{ m: number | null }>('SELECT SUM(total_distance_m) AS m FROM work_sessions WHERE company_id = ? AND employee_id = ? AND punch_in_at >= ?', [s.company_id, s.employee_id, istDayStart()]);
    await this.live.patch(s.company_id, s.employee_id, { todayDistanceM: Number(today?.m ?? 0) });
    this.hub.emit(s.company_id, s.employee_id, 'session.updated', {
      sessionId: String(sessionId), employeeId: String(s.employee_id), status: s.status, totalDistanceM: d.distanceM, estimatedDistanceM: d.estimatedM,
      pointCount: rows.length, gapCount: d.gapCount, lastPointAt: last ? new Date(last.recorded_at).toISOString() : null,
    });
  }

  private async writeStops(companyId: number, employeeId: number, sessionId: number, pts: TrackPoint[], radiusM: number, minMinutes: number, open: boolean) {
    const found = detectStops(pts, radiusM, minMinutes, open);
    const existing = await this.db.q<{ id: number; arrived_at: Date; address: string | null; center_lat: number; center_lng: number }>('SELECT id, arrived_at, address, center_lat, center_lng FROM stops WHERE session_id = ?', [sessionId]);
    const prevAddr = new Map(existing.map((e) => [new Date(e.arrived_at).getTime(), e.address]));
    const clients = found.length
      ? await this.db.q<{ id: number; lat: number; lng: number; radius_m: number }>('SELECT id, lat, lng, radius_m FROM clients WHERE company_id = ? AND deleted_at IS NULL AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?', (() => {
          const lats = found.map((f) => f.lat);
          const lngs = found.map((f) => f.lng);
          const b1 = boundingBox(Math.min(...lats), Math.min(...lngs), 1000);
          const b2 = boundingBox(Math.max(...lats), Math.max(...lngs), 1000);
          return [companyId, b1.minLat, b2.maxLat, b1.minLng, b2.maxLng];
        })())
      : [];
    const visits = await this.db.q<{ id: number; client_id: number; check_in_at: Date; check_out_at: Date | null }>('SELECT id, client_id, check_in_at, check_out_at FROM visits WHERE session_id = ?', [sessionId]);
    await this.db.exec('DELETE FROM stops WHERE session_id = ?', [sessionId]);
    for (const st of found) {
      const client = clients.map((c) => ({ c, d: haversine(st.lat, st.lng, c.lat, c.lng) })).filter((x) => x.d <= x.c.radius_m).sort((a, b) => a.d - b.d)[0]?.c;
      const end = st.departedAt || Date.now();
      const visit = visits.find((v) => new Date(v.check_in_at).getTime() <= end && (v.check_out_at ? new Date(v.check_out_at).getTime() : Date.now()) >= st.arrivedAt);
      const r = await this.db.exec(
        'INSERT INTO stops (company_id, session_id, employee_id, center_lat, center_lng, arrived_at, departed_at, duration_s, point_count, address, matched_client_id, matched_visit_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        [companyId, sessionId, employeeId, Math.round(st.lat * 1e7) / 1e7, Math.round(st.lng * 1e7) / 1e7, new Date(st.arrivedAt), st.departedAt ? new Date(st.departedAt) : null, st.durationS, st.pointCount, prevAddr.get(st.arrivedAt) ?? null, client?.id ?? visit?.client_id ?? null, visit?.id ?? null],
      );
      if (!prevAddr.get(st.arrivedAt)) this.jobs.enqueue('geocode.stop:' + r.insertId, () => this.geocodeStop(companyId, r.insertId, st.lat, st.lng));
      if (st.durationS > 3600 && !client && !visit) {
        const zone = await this.fences.allowedCheck(companyId, st.lat, st.lng);
        const atOffice = zone.configured && zone.inside;
        if (!atOffice) {
          await this.alerts.raise({ companyId, employeeId, sessionId, type: 'LONG_STOP', severity: 'INFO', message: `Stopped for ${Math.round(st.durationS / 60)} min at a place that is not a client or office`, dedupeKey: `LONG_STOP:${sessionId}:${st.arrivedAt}`, data: { lat: st.lat, lng: st.lng } });
        }
      }
    }
  }

  private async geocodeStop(companyId: number, stopId: number, lat: number, lng: number) {
    const address = await this.maps.reverse(companyId, lat, lng);
    if (address) await this.db.exec('UPDATE stops SET address = ? WHERE id = ?', [address, stopId]);
  }

  private async flagVisitsWithoutStops(companyId: number, sessionId: number) {
    const rows = await this.db.q<{ id: number; check_in_at: Date; check_out_at: Date; check_in_lat: number; check_in_lng: number; flags: unknown }>(
      'SELECT id, check_in_at, check_out_at, check_in_lat, check_in_lng, flags FROM visits WHERE session_id = ? AND check_out_at IS NOT NULL', [sessionId],
    );
    if (!rows.length) return;
    const stops = await this.db.q<{ center_lat: number; center_lng: number; arrived_at: Date; departed_at: Date | null }>('SELECT center_lat, center_lng, arrived_at, departed_at FROM stops WHERE session_id = ?', [sessionId]);
    for (const v of rows) {
      const inT = new Date(v.check_in_at).getTime() - 5 * 60000;
      const outT = new Date(v.check_out_at).getTime() + 5 * 60000;
      const match = stops.some((st) => new Date(st.arrived_at).getTime() <= outT && (st.departed_at ? new Date(st.departed_at).getTime() : Date.now()) >= inT && haversine(st.center_lat, st.center_lng, v.check_in_lat, v.check_in_lng) <= 200);
      const flags = new Set<string>(typeof v.flags === 'string' ? (JSON.parse(v.flags) as string[]) : ((v.flags as string[] | null) ?? []));
      const had = flags.has('NO_STOP_MATCH');
      if (match) flags.delete('NO_STOP_MATCH');
      else flags.add('NO_STOP_MATCH');
      if (had !== flags.has('NO_STOP_MATCH')) await this.db.exec('UPDATE visits SET flags = ? WHERE id = ?', [JSON.stringify([...flags]), v.id]);
    }
  }

  private async writeRoute(companyId: number, sessionId: number, segments: ReturnType<typeof computeDistance>['segments']) {
    const values = segments.map((seg, i) => {
      const simp = seg.kind === 'TRACK' ? simplify(seg.points, 5) : seg.points;
      const first = seg.points[0];
      const lastP = seg.points[seg.points.length - 1];
      return [companyId, sessionId, i, seg.kind, first.id, lastP.id, new Date(first.t), new Date(lastP.t), Math.round(seg.distanceM), Math.round((lastP.t - first.t) / 1000), encodePolyline(simp)];
    });
    await this.db.tx(async (conn) => {
      await conn.query('DELETE FROM route_segments WHERE session_id = ?', [sessionId]);
      if (values.length) {
        await conn.query('INSERT INTO route_segments (company_id, session_id, seq, kind, from_point_id, to_point_id, started_at, ended_at, distance_m, duration_s, polyline) VALUES ?', [values]);
      }
    });
  }
}
