import { Controller, Get, Query } from '@nestjs/common';
import { IsOptional, Matches } from 'class-validator';
import type { LiveStatus } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { Auth, Dashboard } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { scopeClause } from '../common/scope';
import { istDayStart } from '../common/time';
import { SettingsService } from '../settings/settings.service';
import { AlertsService } from '../alerts/alerts.service';
import { LiveService, LiveState } from './live.service';
import { WsHub } from './ws.hub';

class SummaryQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
}

export function deriveStatus(l: LiveState | undefined, noSignalMinutes: number, onDuty: boolean): LiveStatus {
  if (!l || !onDuty) return 'OFF_DUTY';
  if (l.status === 'GPS_OFF') return 'GPS_OFF';
  const lastSignal = Math.max(l.lastPointAt ? new Date(l.lastPointAt).getTime() : 0, l.lastHeartbeatAt ? new Date(l.lastHeartbeatAt).getTime() : 0);
  if (!lastSignal || Date.now() - lastSignal > noSignalMinutes * 60000) return 'OFFLINE';
  const movingRecently = l.lastMovingAt && Date.now() - new Date(l.lastMovingAt).getTime() < 3 * 60000 && (l.speedMps ?? 0) > 1;
  return movingRecently ? 'ON_DUTY_MOVING' : 'ON_DUTY_STOPPED';
}

@Dashboard()
@Controller('admin')
export class LiveController {
  constructor(
    private readonly db: DbService,
    private readonly live: LiveService,
    private readonly settings: SettingsService,
    private readonly alerts: AlertsService,
    private readonly hub: WsHub,
  ) {}

  async liveList(who: AdminPrincipal) {
    const scope = scopeClause(who, 'e');
    const emps = await this.db.q<{ id: number; employee_code: string; name: string; team: string | null; phone: string; manager_id: number | null; device_id: string | null; open_session: number | null }>(
      `SELECT e.id, e.employee_code, e.name, e.team, e.phone, e.manager_id, d.device_id,
        (SELECT s.id FROM work_sessions s WHERE s.company_id = e.company_id AND s.employee_id = e.id AND s.status = 'OPEN' LIMIT 1) AS open_session
       FROM employees e LEFT JOIN devices d ON d.employee_id = e.id AND d.is_active = 1
       WHERE e.company_id = ? AND e.deleted_at IS NULL AND e.status = 'ACTIVE' AND ${scope.sql} ORDER BY e.name`,
      [who.companyId, ...scope.params],
    );
    const states = await this.live.all(who.companyId);
    const km = await this.db.q<{ employee_id: number; m: number }>('SELECT employee_id, SUM(total_distance_m) AS m FROM work_sessions WHERE company_id = ? AND punch_in_at >= ? GROUP BY employee_id', [who.companyId, istDayStart()]);
    const kmMap = new Map(km.map((r) => [Number(r.employee_id), Number(r.m)]));
    const cfg = await this.settings.get(who.companyId);
    return emps.map((e) => {
      const l = states.get(String(e.id));
      const onDuty = e.open_session !== null;
      return {
        employeeId: String(e.id), employeeCode: e.employee_code, name: e.name, team: e.team, phone: e.phone, managerId: e.manager_id === null ? null : String(e.manager_id),
        deviceBound: !!e.device_id, sessionId: onDuty ? String(e.open_session) : null, status: deriveStatus(l, cfg.noSignalMinutes, onDuty), since: l?.since ?? null,
        lat: l?.lat ?? null, lng: l?.lng ?? null, accuracyM: l?.accuracyM ?? null, speedMps: l?.speedMps ?? null, bearing: l?.bearing ?? null,
        batteryPct: l?.batteryPct ?? null, isMock: l?.isMock ?? false, lastPointAt: l?.lastPointAt ?? null, lastHeartbeatAt: l?.lastHeartbeatAt ?? null,
        lastEvent: l?.lastEvent ?? null, todayDistanceM: kmMap.get(Number(e.id)) ?? 0, currentVisit: onDuty ? l?.currentVisit ?? null : null,
      };
    });
  }

  @Get('live')
  async liveAll(@Auth() who: AdminPrincipal) {
    return this.liveList(who);
  }

  @Get('dashboard/summary')
  async summary(@Auth() who: AdminPrincipal, @Query() q: SummaryQuery) {
    const list = await this.liveList(who);
    const by = (s: LiveStatus) => list.filter((l) => l.status === s).length;
    const scope = scopeClause(who, 'e');
    const dayStart = q.date ? new Date(q.date + 'T00:00:00+05:30') : istDayStart();
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const totals = await this.db.one<{ m: number | null; est: number | null; present: number }>(
      `SELECT SUM(s.total_distance_m) AS m, SUM(s.estimated_distance_m) AS est, COUNT(DISTINCT s.employee_id) AS present FROM work_sessions s JOIN employees e ON e.id = s.employee_id
       WHERE s.company_id = ? AND s.punch_in_at >= ? AND s.punch_in_at < ? AND ${scope.sql}`,
      [who.companyId, dayStart, dayEnd, ...scope.params],
    );
    const visits = await this.db.one<{ c: number }>(`SELECT COUNT(*) AS c FROM visits v JOIN employees e ON e.id = v.employee_id WHERE v.company_id = ? AND v.check_in_at >= ? AND v.check_in_at < ? AND ${scope.sql}`, [who.companyId, dayStart, dayEnd, ...scope.params]);
    return {
      date: new Date(dayStart.getTime() + 5.5 * 3600000).toISOString().slice(0, 10),
      employees: list.length,
      onDuty: list.filter((l) => l.status !== 'OFF_DUTY').length,
      moving: by('ON_DUTY_MOVING'),
      stopped: by('ON_DUTY_STOPPED'),
      offline: by('OFFLINE'),
      gpsOff: by('GPS_OFF'),
      offDuty: by('OFF_DUTY'),
      presentToday: Number(totals?.present ?? 0),
      totalDistanceM: Number(totals?.m ?? 0),
      estimatedDistanceM: Number(totals?.est ?? 0),
      visits: Number(visits?.c ?? 0),
      openAlerts: await this.alerts.openCount(who),
      liveMode: this.live.mode,
      socketConnections: this.hub.connections,
    };
  }
}
