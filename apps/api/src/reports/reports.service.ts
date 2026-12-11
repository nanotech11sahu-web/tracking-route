import { Injectable, Logger } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DbService, Param } from '../db/db.service';
import { scopeClause } from '../common/scope';
import { hhmmToMinutes, istDate } from '../common/time';
import type { AdminPrincipal } from '../auth/auth.types';
import { SettingsService } from '../settings/settings.service';

export type ReportType = 'daily' | 'attendance' | 'distance' | 'visits';
export const REPORT_TYPES: ReportType[] = ['daily', 'attendance', 'distance', 'visits'];

export interface DayCell {
  date: string;
  status: 'PRESENT' | 'LATE' | 'HALF_DAY' | 'ABSENT' | 'WEEK_OFF' | 'AUTO_PUNCH_OUT' | 'ON_DUTY' | 'UPCOMING';
  firstIn: string | null;
  lastOut: string | null;
  onDutyS: number;
  distanceM: number;
  estimatedDistanceM: number;
  sessions: number;
}

interface EmpRow {
  id: number;
  employee_code: string;
  name: string;
  team: string | null;
  shift_start: string | null;
  work_days: string;
}

interface SessRow {
  employee_id: number;
  punch_in_at: Date;
  punch_out_at: Date | null;
  status: string;
  punch_out_reason: string | null;
  total_distance_m: number;
  estimated_distance_m: number;
  moving_time_s: number;
  stopped_time_s: number;
  gap_count: number;
}

const LATE_GRACE_MIN = 15;
const HALF_DAY_S = 4 * 3600;

const istDay = (d: Date) => istDate(new Date(d));
const weekday = (day: string) => {
  const w = new Date(day + 'T12:00:00+05:30').getUTCDay();
  return w === 0 ? 7 : w;
};

export function daysBetween(from: Date, to: Date): string[] {
  const out: string[] = [];
  let d = istDay(from);
  const end = istDay(to);
  while (d <= end && out.length < 400) {
    out.push(d);
    d = new Date(new Date(d + 'T12:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
  }
  return out;
}

export function classifyDay(day: string, emp: { work_days: string; shift_start: string | null }, defaultShift: string, sessions: SessRow[], today: string): DayCell {
  const first = sessions.reduce<Date | null>((a, s) => (!a || new Date(s.punch_in_at) < a ? new Date(s.punch_in_at) : a), null);
  const lastOut = sessions.reduce<Date | null>((a, s) => (s.punch_out_at && (!a || new Date(s.punch_out_at) > a) ? new Date(s.punch_out_at) : a), null);
  const onDutyS = sessions.reduce((a, s) => a + Math.max(0, ((s.punch_out_at ? new Date(s.punch_out_at).getTime() : Date.now()) - new Date(s.punch_in_at).getTime()) / 1000), 0);
  const cell: DayCell = {
    date: day, status: 'ABSENT', firstIn: first?.toISOString() ?? null, lastOut: lastOut?.toISOString() ?? null, onDutyS: Math.round(onDutyS),
    distanceM: sessions.reduce((a, s) => a + s.total_distance_m, 0), estimatedDistanceM: sessions.reduce((a, s) => a + s.estimated_distance_m, 0), sessions: sessions.length,
  };
  const workDay = emp.work_days.split(',').includes(String(weekday(day)));
  if (!sessions.length) {
    cell.status = day > today ? 'UPCOMING' : workDay ? 'ABSENT' : 'WEEK_OFF';
    return cell;
  }
  if (sessions.some((s) => s.status === 'OPEN')) cell.status = 'ON_DUTY';
  else if (sessions.some((s) => s.status === 'AUTO_CLOSED')) cell.status = 'AUTO_PUNCH_OUT';
  else if (onDutyS < HALF_DAY_S) cell.status = 'HALF_DAY';
  else cell.status = 'PRESENT';
  if (cell.status === 'PRESENT' || cell.status === 'ON_DUTY') {
    const ist = new Date((first as Date).getTime() + 5.5 * 3600000);
    const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    if (mins > hhmmToMinutes(emp.shift_start ?? defaultShift) + LATE_GRACE_MIN && cell.status === 'PRESENT') cell.status = 'LATE';
  }
  return cell;
}

@Injectable()
export class ReportsService {
  private readonly log = new Logger('Reports');

  constructor(private readonly db: DbService, private readonly settings: SettingsService) {}

  private async employees(who: AdminPrincipal, f: { team?: string; employeeId?: number }) {
    const scope = scopeClause(who, 'e');
    const where = ['e.company_id = ?', 'e.deleted_at IS NULL', scope.sql];
    const params: Param[] = [who.companyId, ...scope.params];
    if (f.team) (where.push('e.team = ?'), params.push(f.team));
    if (f.employeeId) (where.push('e.id = ?'), params.push(f.employeeId));
    return this.db.q<EmpRow>(`SELECT e.id, e.employee_code, e.name, e.team, e.shift_start, e.work_days FROM employees e WHERE ${where.join(' AND ')} ORDER BY e.name`, params);
  }

  private async sessions(companyId: number, ids: number[], from: Date, to: Date) {
    if (!ids.length) return [];
    return this.db.q<SessRow>(
      'SELECT employee_id, punch_in_at, punch_out_at, status, punch_out_reason, total_distance_m, estimated_distance_m, moving_time_s, stopped_time_s, gap_count FROM work_sessions WHERE company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ?',
      [companyId, ids, from, to],
    );
  }

  async attendance(who: AdminPrincipal, from: Date, to: Date, f: { team?: string; employeeId?: number } = {}) {
    const cfg = await this.settings.get(who.companyId);
    const emps = await this.employees(who, f);
    const sess = await this.sessions(who.companyId, emps.map((e) => e.id), from, to);
    const days = daysBetween(from, to);
    const today = istDate();
    const byKey = new Map<string, SessRow[]>();
    for (const s of sess) {
      const k = s.employee_id + ':' + istDay(s.punch_in_at);
      byKey.set(k, [...(byKey.get(k) ?? []), s]);
    }
    const rows = emps.map((e) => {
      const cells = days.map((d) => classifyDay(d, e, cfg.shiftStart, byKey.get(e.id + ':' + d) ?? [], today));
      const count = (st: DayCell['status']) => cells.filter((c) => c.status === st).length;
      return {
        employeeId: String(e.id), employeeCode: e.employee_code, name: e.name, team: e.team, days: cells,
        totals: { present: count('PRESENT') + count('LATE') + count('ON_DUTY'), late: count('LATE'), halfDay: count('HALF_DAY'), absent: count('ABSENT'), autoPunchOut: count('AUTO_PUNCH_OUT'), distanceM: cells.reduce((a, c) => a + c.distanceM, 0) },
      };
    });
    return { from: days[0], to: days[days.length - 1], days, rows };
  }

  async daily(who: AdminPrincipal, from: Date, to: Date, f: { team?: string; employeeId?: number } = {}) {
    const att = await this.attendance(who, from, to, f);
    const ids = att.rows.map((r) => Number(r.employeeId));
    const visits = ids.length ? await this.db.q<{ employee_id: number; d: string; c: number }>("SELECT employee_id, DATE(CONVERT_TZ(check_in_at, '+00:00', '+05:30')) AS d, COUNT(*) AS c FROM visits WHERE company_id = ? AND employee_id IN (?) AND check_in_at BETWEEN ? AND ? GROUP BY employee_id, d", [who.companyId, ids, from, to]) : [];
    const alerts = ids.length ? await this.db.q<{ employee_id: number; d: string; c: number }>("SELECT employee_id, DATE(CONVERT_TZ(created_at, '+00:00', '+05:30')) AS d, COUNT(*) AS c FROM alerts WHERE company_id = ? AND employee_id IN (?) AND created_at BETWEEN ? AND ? GROUP BY employee_id, d", [who.companyId, ids, from, to]) : [];
    const key = (e: number, d: string | Date) => e + ':' + (typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10));
    const vMap = new Map(visits.map((v) => [key(v.employee_id, v.d), Number(v.c)]));
    const aMap = new Map(alerts.map((v) => [key(v.employee_id, v.d), Number(v.c)]));
    const items = att.rows.flatMap((r) =>
      r.days.filter((d) => d.status !== 'UPCOMING').map((d) => ({
        date: d.date, employeeId: r.employeeId, employeeCode: r.employeeCode, name: r.name, team: r.team, status: d.status, firstIn: d.firstIn, lastOut: d.lastOut,
        onDutyS: d.onDutyS, distanceM: d.distanceM, estimatedDistanceM: d.estimatedDistanceM, visits: vMap.get(key(Number(r.employeeId), d.date)) ?? 0, alerts: aMap.get(key(Number(r.employeeId), d.date)) ?? 0,
      })),
    );
    return { from: att.from, to: att.to, items };
  }

  async distance(who: AdminPrincipal, from: Date, to: Date, f: { team?: string; employeeId?: number } = {}) {
    const emps = await this.employees(who, f);
    const sess = await this.sessions(who.companyId, emps.map((e) => e.id), from, to);
    const days = daysBetween(from, to);
    const byDay = new Map(days.map((d) => [d, 0]));
    const rows = emps.map((e) => {
      const mine = sess.filter((s) => s.employee_id === e.id);
      mine.forEach((s) => byDay.set(istDay(s.punch_in_at), (byDay.get(istDay(s.punch_in_at)) ?? 0) + s.total_distance_m));
      return {
        employeeId: String(e.id), employeeCode: e.employee_code, name: e.name, team: e.team, sessions: mine.length,
        distanceM: mine.reduce((a, s) => a + s.total_distance_m, 0), estimatedDistanceM: mine.reduce((a, s) => a + s.estimated_distance_m, 0),
        movingTimeS: mine.reduce((a, s) => a + s.moving_time_s, 0), stoppedTimeS: mine.reduce((a, s) => a + s.stopped_time_s, 0), gaps: mine.reduce((a, s) => a + s.gap_count, 0),
      };
    });
    return { from: days[0], to: days[days.length - 1], rows, byDay: [...byDay.entries()].map(([date, distanceM]) => ({ date, distanceM })) };
  }

  async visits(who: AdminPrincipal, from: Date, to: Date, f: { team?: string; employeeId?: number } = {}) {
    const emps = await this.employees(who, f);
    const ids = emps.map((e) => e.id);
    const rows = ids.length
      ? await this.db.q<{ employee_id: number; outcome: string | null; flagged: number; c: number; dur: number | null }>(
          `SELECT employee_id, COALESCE(result, outcome) AS outcome, JSON_LENGTH(flags) > 0 AS flagged, COUNT(*) AS c, AVG(TIMESTAMPDIFF(SECOND, check_in_at, check_out_at)) AS dur
           FROM visits WHERE company_id = ? AND employee_id IN (?) AND check_in_at BETWEEN ? AND ? GROUP BY employee_id, COALESCE(result, outcome), flagged`,
          [who.companyId, ids, from, to],
        )
      : [];
    const byOutcome: Record<string, number> = {};
    const out = emps.map((e) => {
      const mine = rows.filter((r) => r.employee_id === e.id);
      const outcomes: Record<string, number> = {};
      for (const r of mine) {
        const k = r.outcome ?? 'OPEN';
        outcomes[k] = (outcomes[k] ?? 0) + Number(r.c);
        byOutcome[k] = (byOutcome[k] ?? 0) + Number(r.c);
      }
      const total = mine.reduce((a, r) => a + Number(r.c), 0);
      const durSum = mine.reduce((a, r) => a + (r.dur ?? 0) * Number(r.c), 0);
      return { employeeId: String(e.id), employeeCode: e.employee_code, name: e.name, team: e.team, visits: total, flagged: mine.filter((r) => r.flagged).reduce((a, r) => a + Number(r.c), 0), avgDurationS: total ? Math.round(durSum / total) : 0, outcomes };
    });
    return { rows: out, byOutcome };
  }

  async run(type: ReportType, who: AdminPrincipal, from: Date, to: Date, f: { team?: string; employeeId?: number }) {
    switch (type) {
      case 'daily':
        return this.daily(who, from, to, f);
      case 'attendance':
        return this.attendance(who, from, to, f);
      case 'distance':
        return this.distance(who, from, to, f);
      default:
        return this.visits(who, from, to, f);
    }
  }

  table(type: ReportType, data: unknown): { headers: string[]; rows: Array<Array<string | number>> } {
    const km = (m: number) => Math.round(m / 100) / 10;
    const hrs = (s: number) => Math.round(s / 360) / 10;
    const t = (s: string | null) => (s ? new Date(new Date(s).getTime() + 5.5 * 3600000).toISOString().slice(11, 16) : '');
    if (type === 'daily') {
      const d = data as Awaited<ReturnType<ReportsService['daily']>>;
      return { headers: ['Date', 'Code', 'Name', 'Team', 'Status', 'First in', 'Last out', 'On duty (h)', 'Km (GPS)', 'Estimated km', 'Visits', 'Alerts'], rows: d.items.map((i) => [i.date, i.employeeCode, i.name, i.team ?? '', i.status, t(i.firstIn), t(i.lastOut), hrs(i.onDutyS), km(i.distanceM), km(i.estimatedDistanceM), i.visits, i.alerts]) };
    }
    if (type === 'attendance') {
      const d = data as Awaited<ReturnType<ReportsService['attendance']>>;
      return { headers: ['Code', 'Name', 'Team', ...d.days, 'Present', 'Late', 'Half day', 'Absent'], rows: d.rows.map((r) => [r.employeeCode, r.name, r.team ?? '', ...r.days.map((c) => c.status), r.totals.present, r.totals.late, r.totals.halfDay, r.totals.absent]) };
    }
    if (type === 'distance') {
      const d = data as Awaited<ReturnType<ReportsService['distance']>>;
      return { headers: ['Code', 'Name', 'Team', 'Sessions', 'Km (GPS)', 'Estimated km', 'Moving (h)', 'Stopped (h)', 'Gaps'], rows: d.rows.map((r) => [r.employeeCode, r.name, r.team ?? '', r.sessions, km(r.distanceM), km(r.estimatedDistanceM), hrs(r.movingTimeS), hrs(r.stoppedTimeS), r.gaps]) };
    }
    const d = data as Awaited<ReturnType<ReportsService['visits']>>;
    const outcomes = Object.keys(d.byOutcome).sort();
    return { headers: ['Code', 'Name', 'Team', 'Visits', 'Flagged', 'Avg minutes', ...outcomes], rows: d.rows.map((r) => [r.employeeCode, r.name, r.team ?? '', r.visits, r.flagged, Math.round(r.avgDurationS / 60), ...outcomes.map((o) => r.outcomes[o] ?? 0)]) };
  }

  async render(format: 'csv' | 'xlsx', type: ReportType, data: unknown): Promise<{ buffer: Buffer; rows: number; mime: string }> {
    const { headers, rows } = this.table(type, data);
    if (format === 'csv') {
      const esc = (v: string | number) => {
        const s = String(v);
        const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
        return /[",\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
      };
      const text = '﻿' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
      return { buffer: Buffer.from(text, 'utf8'), rows: rows.length, mime: 'text/csv; charset=utf-8' };
    }
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(type);
    ws.addRow(headers).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.columns.forEach((c: Partial<ExcelJS.Column>) => (c.width = 14));
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), rows: rows.length, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }

  async rollup(day: string): Promise<number> {
    const companies = await this.db.q<{ id: number }>("SELECT id FROM companies WHERE status = 'ACTIVE' AND deleted_at IS NULL");
    let n = 0;
    for (const c of companies) {
      const fake: AdminPrincipal = { kind: 'USER', id: 0, companyId: Number(c.id), role: 'SUPER_ADMIN', name: 'system' };
      const from = new Date(day + 'T00:00:00+05:30');
      const to = new Date(day + 'T23:59:59.999+05:30');
      const d = await this.daily(fake, from, to);
      for (const i of d.items) {
        const stops = await this.db.one<{ c: number }>('SELECT COUNT(*) AS c FROM stops WHERE company_id = ? AND employee_id = ? AND arrived_at BETWEEN ? AND ?', [c.id, Number(i.employeeId), from, to]);
        await this.db.exec(
          `INSERT INTO daily_summaries (company_id, employee_id, day, first_punch_in, last_punch_out, session_count, on_duty_s, distance_m, estimated_distance_m, visit_count, stop_count, alert_count, status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE first_punch_in = VALUES(first_punch_in), last_punch_out = VALUES(last_punch_out), session_count = VALUES(session_count),
           on_duty_s = VALUES(on_duty_s), distance_m = VALUES(distance_m), estimated_distance_m = VALUES(estimated_distance_m), visit_count = VALUES(visit_count), stop_count = VALUES(stop_count),
           alert_count = VALUES(alert_count), status = VALUES(status)`,
          [c.id, Number(i.employeeId), day, i.firstIn ? new Date(i.firstIn) : null, i.lastOut ? new Date(i.lastOut) : null, i.status === 'ABSENT' || i.status === 'WEEK_OFF' ? 0 : 1, i.onDutyS, i.distanceM, i.estimatedDistanceM, i.visits, Number(stops?.c ?? 0), i.alerts, i.status],
        );
        n++;
      }
    }
    return n;
  }
}
