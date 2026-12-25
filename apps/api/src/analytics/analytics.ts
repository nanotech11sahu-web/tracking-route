import { Controller, Get, Module, Param as RouteParam, Query } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { LIMITS } from '@fieldtrack/shared';
import { Injectable } from '@nestjs/common';
import { DbService, Param } from '../db/db.service';
import { scopeClause } from '../common/scope';
import { istDate, parseDateRange } from '../common/time';
import { notFound } from '../common/errors';
import { Auth, Dashboard } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { ReportsService, daysBetween } from '../reports/reports.service';
import { ReportsModule } from '../reports/reports.controller';

/**
 * Chart data for the Reports area. Every number comes from rows the app already saves
 * (sessions, visits, shops, stops, alerts, audit log); nothing here writes anything.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export const ANALYTICS_PAGES = ['overview', 'funnel', 'performance', 'followups', 'coverage', 'time', 'travel', 'attendance', 'system'] as const;
export type AnalyticsPage = (typeof ANALYTICS_PAGES)[number];

class AnalyticsQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() @MaxLength(60) team?: string;
  @IsOptional() @Matches(/^\d+$/) employeeId?: string;
}

interface Emp {
  id: number;
  employee_code: string;
  name: string;
  team: string | null;
  manager_id: number | null;
  manager_name: string | null;
  shift_start: string | null;
  shift_end: string | null;
  work_days: string;
}

interface Ctx {
  who: AdminPrincipal;
  from: Date;
  to: Date;
  fromDay: string;
  toDay: string;
  today: string;
  emps: Emp[];
  ids: number[];
  names: Map<number, string>;
}

const IST = (c: string) => `DATE_ADD(${c}, INTERVAL 330 MINUTE)`;
const n = (v: unknown) => Number(v ?? 0) || 0;
const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? r1((a / b) * 100) : 0);
const WON = 'ORDER_RECEIVED';
const INTERESTED = ['INTERESTED', 'CALL_SCHEDULED', 'ORDER_RECEIVED'];
const dayMs = 86400000;
const dayStr = (d: Date) => istDate(d);
const shiftDay = (d: string, k: number) => new Date(new Date(d + 'T12:00:00Z').getTime() + k * dayMs).toISOString().slice(0, 10);
const weekdayOf = (d: string) => {
  const w = new Date(d + 'T12:00:00+05:30').getUTCDay();
  return w === 0 ? 7 : w;
};

function quartiles(a: number[]) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const q = (p: number) => {
    const i = (s.length - 1) * p;
    const lo = Math.floor(i);
    return r1(s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo));
  };
  return { min: r1(s[0]), q1: q(0.25), median: q(0.5), q3: q(0.75), max: r1(s[s.length - 1]), count: s.length };
}

function histogram(values: number[], edges: number[], labels: string[]) {
  const out = labels.map((label) => ({ label, value: 0 }));
  for (const v of values) {
    let i = edges.findIndex((e) => v < e);
    if (i < 0) i = labels.length - 1;
    out[i].value++;
  }
  return out;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: DbService, private readonly reports: ReportsService) {}

  private async context(who: AdminPrincipal, q: { from?: string; to?: string; team?: string; employeeId?: string }): Promise<Ctx> {
    const r = parseDateRange(q.from, q.to, LIMITS.maxReportRangeDays, 30);
    const scope = scopeClause(who, 'e');
    const where = ['e.company_id = ?', 'e.deleted_at IS NULL', scope.sql];
    const params: Param[] = [who.companyId, ...scope.params];
    if (q.team) (where.push('e.team = ?'), params.push(q.team));
    if (q.employeeId) (where.push('e.id = ?'), params.push(Number(q.employeeId)));
    const emps = await this.db.q<Emp>(
      `SELECT e.id, e.employee_code, e.name, e.team, e.manager_id, m.name AS manager_name, e.shift_start, e.shift_end, e.work_days
       FROM employees e LEFT JOIN users m ON m.id = e.manager_id AND m.company_id = e.company_id WHERE ${where.join(' AND ')} ORDER BY e.name`,
      params,
    );
    return { who, from: r.from, to: r.to, fromDay: dayStr(r.from), toDay: dayStr(r.to), today: istDate(), emps, ids: emps.length ? emps.map((e) => e.id) : [0], names: new Map(emps.map((e) => [e.id, e.name])) };
  }

  async run(page: string, who: AdminPrincipal, q: { from?: string; to?: string; team?: string; employeeId?: string }) {
    if (!(ANALYTICS_PAGES as readonly string[]).includes(page)) throw notFound('Report');
    const c = await this.context(who, q);
    const meta = { from: c.fromDay, to: c.toDay, staff: c.emps.length };
    const fn = this[page as AnalyticsPage].bind(this) as (c: Ctx, q: { team?: string; employeeId?: string }) => Promise<Row>;
    return { page, ...meta, ...(await fn(c, q)) };
  }

  /** Visits of the chosen staff in the period, shop visits only. */
  private vWhere(alias = 'v') {
    return `${alias}.company_id = ? AND ${alias}.employee_id IN (?) AND ${alias}.business_id IS NOT NULL AND ${alias}.check_in_at BETWEEN ? AND ?`;
  }
  private vParams(c: Ctx, from = c.from, to = c.to): Param[] {
    return [c.who.companyId, c.ids, from, to];
  }

  // ───────────────────────────── 1. Overview ─────────────────────────────
  private async period(c: Ctx, from: Date, to: Date) {
    const [v, s, a, f] = await Promise.all([
      this.db.one<Row>(`SELECT COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()}`, this.vParams(c, from, to)),
      this.db.one<Row>('SELECT COUNT(DISTINCT employee_id) AS staff, SUM(total_distance_m) AS dist FROM work_sessions WHERE company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ?', [c.who.companyId, c.ids, from, to]),
      this.db.one<Row>("SELECT COUNT(*) AS n FROM alerts WHERE company_id = ? AND employee_id IN (?) AND status <> 'RESOLVED'", [c.who.companyId, c.ids]),
      this.db.one<Row>(
        `SELECT COUNT(*) AS n FROM visits v WHERE v.company_id = ? AND v.employee_id IN (?) AND v.follow_up_date < ? AND NOT EXISTS
           (SELECT 1 FROM visits v2 WHERE v2.company_id = v.company_id AND v2.business_id = v.business_id AND v2.check_in_at > v.check_in_at)`,
        [c.who.companyId, c.ids, c.today],
      ),
    ]);
    const visits = n(v?.visits);
    const orders = n(v?.orders);
    return { visits, orders, conversion: pct(orders, visits), km: r1(n(s?.dist) / 1000), staff: n(s?.staff), openAlerts: n(a?.n), overdueFollowUps: n(f?.n) };
  }

  private async overview(c: Ctx) {
    const span = c.to.getTime() - c.from.getTime() + 1;
    const prevTo = new Date(c.from.getTime() - 1);
    const prevFrom = new Date(c.from.getTime() - span);
    const [cur, prev] = await Promise.all([this.period(c, c.from, c.to), this.period(c, prevFrom, prevTo)]);

    const days = daysBetween(c.from, c.to);
    const [vd, sd] = await Promise.all([
      this.db.q<Row>(`SELECT DATE(${IST('v.check_in_at')}) AS d, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY d`, this.vParams(c)),
      this.db.q<Row>(`SELECT DATE(${IST('punch_in_at')}) AS d, COUNT(DISTINCT employee_id) AS staff, SUM(total_distance_m) AS dist FROM work_sessions WHERE company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ? GROUP BY d`, [c.who.companyId, c.ids, c.from, c.to]),
    ]);
    const key = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
    const vm = new Map(vd.map((r) => [key(r.d), r]));
    const sm = new Map(sd.map((r) => [key(r.d), r]));
    const daily = days.map((d) => ({ date: d, visits: n(vm.get(d)?.visits), orders: n(vm.get(d)?.orders), staff: n(sm.get(d)?.staff), km: r1(n(sm.get(d)?.dist) / 1000) }));

    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 5, 1));
    const [mv, mb] = await Promise.all([
      this.db.q<Row>(`SELECT DATE_FORMAT(${IST('v.check_in_at')}, '%Y-%m') AS m, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE v.company_id = ? AND v.employee_id IN (?) AND v.business_id IS NOT NULL AND v.check_in_at >= ? GROUP BY m ORDER BY m`, [c.who.companyId, c.ids, monthStart]),
      this.db.q<Row>(`SELECT DATE_FORMAT(${IST('created_at')}, '%Y-%m') AS m, COUNT(*) AS shops FROM businesses WHERE company_id = ? AND created_at >= ? GROUP BY m ORDER BY m`, [c.who.companyId, monthStart]),
    ]);
    const months = [...new Set([...mv.map((r) => r.m), ...mb.map((r) => r.m)])].sort();
    const monthly = months.map((m) => ({ month: m, visits: n(mv.find((r) => r.m === m)?.visits), orders: n(mv.find((r) => r.m === m)?.orders), shops: n(mb.find((r) => r.m === m)?.shops) }));

    const [byTeam, byManager] = await Promise.all([
      this.db.q<Row>(`SELECT COALESCE(e.team, 'No team') AS name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN employees e ON e.id = v.employee_id WHERE ${this.vWhere()} GROUP BY name ORDER BY visits DESC LIMIT 12`, this.vParams(c)),
      this.db.q<Row>(`SELECT COALESCE(m.name, 'No manager') AS name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN employees e ON e.id = v.employee_id LEFT JOIN users m ON m.id = e.manager_id AND m.company_id = e.company_id WHERE ${this.vWhere()} GROUP BY name ORDER BY visits DESC LIMIT 12`, this.vParams(c)),
    ]);

    const hourly = await this.db.q<Row>(`SELECT DATE(${IST('v.check_in_at')}) AS d, HOUR(${IST('v.check_in_at')}) AS h, COUNT(*) AS n FROM visits v WHERE v.company_id = ? AND v.employee_id IN (?) AND v.business_id IS NOT NULL AND v.check_in_at >= ? GROUP BY d, h`, [c.who.companyId, c.ids, new Date(Date.now() - 15 * dayMs)]);
    const todayRows = hourly.filter((r) => key(r.d) === c.today);
    const priorDays = new Set(hourly.filter((r) => key(r.d) !== c.today).map((r) => key(r.d))).size || 1;
    const todayByHour = Array.from({ length: 14 }, (_, i) => {
      const h = i + 7;
      return {
        hour: h,
        today: n(todayRows.find((r) => n(r.h) === h)?.n),
        usual: r1(hourly.filter((r) => key(r.d) !== c.today && n(r.h) === h).reduce((a, r) => a + n(r.n), 0) / priorDays),
      };
    });
    return {
      kpis: { current: cur, previous: prev },
      daily, monthly, byTeam: byTeam.map((r) => ({ name: r.name, visits: n(r.visits), orders: n(r.orders) })), byManager: byManager.map((r) => ({ name: r.name, visits: n(r.visits), orders: n(r.orders) })), todayByHour,
    };
  }

  // ───────────────────────── 2. Funnel and conversion ─────────────────────────
  private async funnel(c: Ctx) {
    const base = this.vParams(c);
    const [tot, byEmp, byTeam, byCity, byCat, weekly, mix, purposeResult, byHour, heat, lostByEmp] = await Promise.all([
      this.db.one<Row>(`SELECT COUNT(*) AS visits, SUM(v.result IN (?)) AS interested, SUM(v.follow_up_date IS NOT NULL) AS followup, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()}`, [INTERESTED, ...base]),
      this.db.q<Row>(`SELECT e.id, e.name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN employees e ON e.id = v.employee_id WHERE ${this.vWhere()} GROUP BY e.id, e.name ORDER BY visits DESC LIMIT 40`, base),
      this.db.q<Row>(`SELECT COALESCE(e.team, 'No team') AS name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN employees e ON e.id = v.employee_id WHERE ${this.vWhere()} GROUP BY name ORDER BY visits DESC LIMIT 15`, base),
      this.db.q<Row>(`SELECT COALESCE(NULLIF(b.city, ''), 'Unknown') AS name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN businesses b ON b.id = v.business_id WHERE ${this.vWhere()} GROUP BY name ORDER BY visits DESC LIMIT 15`, base),
      this.db.q<Row>(`SELECT COALESCE(NULLIF(b.category, ''), 'Unknown') AS name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN businesses b ON b.id = v.business_id WHERE ${this.vWhere()} GROUP BY name ORDER BY visits DESC LIMIT 15`, base),
      this.db.q<Row>(`SELECT DATE_FORMAT(DATE_SUB(${IST('v.check_in_at')}, INTERVAL WEEKDAY(${IST('v.check_in_at')}) DAY), '%Y-%m-%d') AS week, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY week ORDER BY week`, base),
      this.db.q<Row>(`SELECT COALESCE(v.result, 'OPEN') AS result, COUNT(*) AS n FROM visits v WHERE ${this.vWhere()} GROUP BY result`, base),
      this.db.q<Row>(`SELECT COALESCE(v.purpose, 'OTHER') AS purpose, COALESCE(v.result, 'OPEN') AS result, COUNT(*) AS n FROM visits v WHERE ${this.vWhere()} GROUP BY purpose, result`, base),
      this.db.q<Row>(`SELECT HOUR(${IST('v.check_in_at')}) AS h, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY h ORDER BY h`, base),
      this.db.q<Row>(`SELECT (DAYOFWEEK(${IST('v.check_in_at')}) + 5) % 7 AS wd, HOUR(${IST('v.check_in_at')}) AS h, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY wd, h`, base),
      this.db.q<Row>(`SELECT e.name, SUM(v.result = 'NOT_INTERESTED') AS not_interested, SUM(v.result = 'OWNER_NOT_AVAILABLE') AS owner_away, SUM(v.result = 'SHOP_CLOSED') AS closed FROM visits v JOIN employees e ON e.id = v.employee_id WHERE ${this.vWhere()} GROUP BY e.id, e.name ORDER BY (SUM(v.result = 'NOT_INTERESTED') + SUM(v.result = 'OWNER_NOT_AVAILABLE') + SUM(v.result = 'SHOP_CLOSED')) DESC LIMIT 15`, base),
    ]);
    const rate = (r: Row) => ({ name: r.name, visits: n(r.visits), orders: n(r.orders), rate: pct(n(r.orders), n(r.visits)) });

    // Visits and days it took each shop to place its first order.
    const winners = await this.db.q<Row>(
      `SELECT v.business_id, v.check_in_at, v.result FROM visits v WHERE v.company_id = ? AND v.business_id IN
         (SELECT DISTINCT v3.business_id FROM visits v3 WHERE ${this.vWhere('v3')} AND v3.result = '${WON}')
       ORDER BY v.business_id, v.check_in_at LIMIT 60000`,
      [c.who.companyId, ...base],
    );
    const toWin: number[] = [];
    const daysToWin: number[] = [];
    let cur = -1, count = 0, first = 0, done = false;
    for (const r of winners) {
      if (r.business_id !== cur) ((cur = r.business_id), (count = 0), (first = new Date(r.check_in_at).getTime()), (done = false));
      if (done) continue;
      count++;
      if (r.result === WON) (toWin.push(count), daysToWin.push(Math.round((new Date(r.check_in_at).getTime() - first) / dayMs)), (done = true));
    }

    // How one visit's result leads to the next visit's result at the same shop.
    const seq = await this.db.q<Row>(`SELECT v.business_id, v.result FROM visits v WHERE ${this.vWhere()} AND v.result IS NOT NULL ORDER BY v.business_id, v.check_in_at LIMIT 60000`, base);
    const flow = new Map<string, number>();
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].business_id !== seq[i - 1].business_id) continue;
      const k = seq[i - 1].result + '>' + seq[i].result;
      flow.set(k, (flow.get(k) ?? 0) + 1);
    }
    const resultChange = [...flow.entries()].map(([k, v]) => ({ from: k.split('>')[0], to: k.split('>')[1], value: v })).sort((a, b) => b.value - a.value).slice(0, 30);

    return {
      funnel: [
        { stage: 'Visits', value: n(tot?.visits) },
        { stage: 'Interested', value: n(tot?.interested) },
        { stage: 'Follow-up set', value: n(tot?.followup) },
        { stage: 'Order received', value: n(tot?.orders) },
      ],
      byEmployee: byEmp.map((r) => ({ ...rate(r), id: String(r.id) })).sort((a, b) => b.rate - a.rate),
      byTeam: byTeam.map(rate), byCity: byCity.map(rate), byCategory: byCat.map(rate),
      weekly: weekly.map((r) => ({ week: r.week, visits: n(r.visits), orders: n(r.orders), rate: pct(n(r.orders), n(r.visits)) })),
      resultMix: mix.map((r) => ({ result: r.result, value: n(r.n) })),
      purposeResult: purposeResult.map((r) => ({ purpose: r.purpose, result: r.result, value: n(r.n) })),
      visitsToWin: histogram(toWin, [2, 3, 4, 5, 6], ['1', '2', '3', '4', '5', '6+']),
      daysToWin: histogram(daysToWin, [1, 4, 8, 15, 31, 61], ['Same day', '1–3 d', '4–7 d', '8–14 d', '15–30 d', '31–60 d', '60+ d']),
      lost: lostByEmp.map((r) => ({ name: r.name, notInterested: n(r.not_interested), ownerAway: n(r.owner_away), closed: n(r.closed) })),
      resultChange,
      byHour: byHour.map((r) => ({ hour: n(r.h), visits: n(r.visits), orders: n(r.orders) })),
      heat: heat.map((r) => ({ weekday: n(r.wd), hour: n(r.h), visits: n(r.visits), orders: n(r.orders) })),
    };
  }

  // ───────────────────────── 3. Employee performance ─────────────────────────
  private async performance(c: Ctx) {
    const base = this.vParams(c);
    const span = c.to.getTime() - c.from.getTime() + 1;
    const prevTo = new Date(c.from.getTime() - 1);
    const prevFrom = new Date(c.from.getTime() - span);
    const [sess, vis, dur, fu, daily, prevVis, added, ramp] = await Promise.all([
      this.db.q<Row>(`SELECT employee_id, COUNT(DISTINCT DATE(${IST('punch_in_at')})) AS days, SUM(total_distance_m) AS dist FROM work_sessions WHERE company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ? GROUP BY employee_id`, [c.who.companyId, c.ids, c.from, c.to]),
      this.db.q<Row>(`SELECT v.employee_id, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY v.employee_id`, base),
      this.db.q<Row>(`SELECT v.employee_id, AVG(TIMESTAMPDIFF(SECOND, v.check_in_at, v.check_out_at)) AS avg_s FROM visits v WHERE ${this.vWhere()} AND v.check_out_at IS NOT NULL GROUP BY v.employee_id`, base),
      this.db.q<Row>(
        `SELECT v.employee_id, COUNT(*) AS due, SUM(EXISTS (SELECT 1 FROM visits v2 WHERE v2.company_id = v.company_id AND v2.business_id = v.business_id AND v2.check_in_at > v.check_in_at AND DATE(${IST('v2.check_in_at')}) <= v.follow_up_date)) AS done
         FROM visits v WHERE v.company_id = ? AND v.employee_id IN (?) AND v.follow_up_date BETWEEN ? AND ? AND v.business_id IS NOT NULL GROUP BY v.employee_id`,
        [c.who.companyId, c.ids, c.fromDay, c.toDay],
      ),
      this.db.q<Row>(`SELECT v.employee_id, DATE(${IST('v.check_in_at')}) AS d, COUNT(*) AS n FROM visits v WHERE ${this.vWhere()} GROUP BY v.employee_id, d`, base),
      this.db.q<Row>(`SELECT v.employee_id, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY v.employee_id`, this.vParams(c, prevFrom, prevTo)),
      this.db.q<Row>('SELECT created_by_employee_id AS employee_id, COUNT(*) AS n FROM businesses WHERE company_id = ? AND created_by_employee_id IN (?) AND created_at BETWEEN ? AND ? GROUP BY created_by_employee_id', [c.who.companyId, c.ids, c.from, c.to]),
      this.db.q<Row>(
        `SELECT t.employee_id, t.m, COUNT(*) AS n FROM (SELECT v.employee_id, TIMESTAMPDIFF(MONTH, f.first, v.check_in_at) AS m FROM visits v
           JOIN (SELECT employee_id, MIN(check_in_at) AS first FROM visits WHERE company_id = ? AND business_id IS NOT NULL GROUP BY employee_id) f ON f.employee_id = v.employee_id
           WHERE v.company_id = ? AND v.employee_id IN (?) AND v.business_id IS NOT NULL) t WHERE t.m < 3 GROUP BY t.employee_id, t.m`,
        [c.who.companyId, c.who.companyId, c.ids],
      ),
    ]);
    const by = (rows: Row[]) => new Map(rows.map((r) => [n(r.employee_id), r]));
    const S = by(sess), V = by(vis), D = by(dur), F = by(fu), P = by(prevVis), A = by(added);
    const upto = c.toDay < c.today ? c.toDay : c.today;
    const span_days = daysBetween(c.from, new Date(upto + 'T12:00:00+05:30'));

    const base_rows = c.emps.map((e) => {
      const workDays = Math.max(1, span_days.filter((d) => e.work_days.split(',').includes(String(weekdayOf(d)))).length);
      const days = n(S.get(e.id)?.days);
      const visits = n(V.get(e.id)?.visits), orders = n(V.get(e.id)?.orders);
      const km = r1(n(S.get(e.id)?.dist) / 1000);
      const due = n(F.get(e.id)?.due), done = n(F.get(e.id)?.done);
      return {
        id: String(e.id), name: e.name, code: e.employee_code, team: e.team, days, workDays, visits, orders, rate: pct(orders, visits), km,
        visitsPerDay: days ? r1(visits / days) : 0, avgVisitMin: Math.round(n(D.get(e.id)?.avg_s) / 60), kmPerVisit: visits ? r1(km / visits) : 0,
        followUpDue: due, followUpDone: done, followUpRate: due ? pct(done, due) : 100, shopsAdded: n(A.get(e.id)?.n), attendance: Math.min(100, pct(days, workDays)),
      };
    });
    const maxPerDay = Math.max(1, ...base_rows.map((r) => r.visitsPerDay));
    const maxRate = Math.max(1, ...base_rows.map((r) => r.rate));
    const maxEff = Math.max(0.0001, ...base_rows.map((r) => (r.km > 0 ? r.visits / r.km : 0)));
    const scorecard = base_rows.map((r) => {
      const radar = {
        attendance: r.attendance, activity: r1((r.visitsPerDay / maxPerDay) * 100), conversion: r1((r.rate / maxRate) * 100), followUps: r.followUpRate,
        efficiency: r.km > 0 ? r1(((r.visits / r.km) / maxEff) * 100) : 0,
      };
      const score = Math.round(Object.values(radar).reduce((a, b) => a + b, 0) / 5);
      return { ...r, radar, score };
    }).sort((a, b) => b.score - a.score);
    const teamAvg = Object.fromEntries(['attendance', 'activity', 'conversion', 'followUps', 'efficiency'].map((k) => [k, scorecard.length ? r1(scorecard.reduce((a, r) => a + (r.radar as Row)[k], 0) / scorecard.length) : 0]));

    const perDay = new Map<number, number[]>();
    for (const r of daily) perDay.set(n(r.employee_id), [...(perDay.get(n(r.employee_id)) ?? []), n(r.n)]);
    const consistency = c.emps.map((e) => ({ name: e.name, ...(quartiles(perDay.get(e.id) ?? []) ?? { min: 0, q1: 0, median: 0, q3: 0, max: 0, count: 0 }) }));
    const change = c.emps.map((e) => ({ name: e.name, current: n(V.get(e.id)?.visits), previous: n(P.get(e.id)?.visits), currentRate: pct(n(V.get(e.id)?.orders), n(V.get(e.id)?.visits)), previousRate: pct(n(P.get(e.id)?.orders), n(P.get(e.id)?.visits)) }));
    const rampUp = c.emps.map((e) => ({ name: e.name, month1: n(ramp.find((r) => n(r.employee_id) === e.id && n(r.m) === 0)?.n), month2: n(ramp.find((r) => n(r.employee_id) === e.id && n(r.m) === 1)?.n), month3: n(ramp.find((r) => n(r.employee_id) === e.id && n(r.m) === 2)?.n) })).filter((r) => r.month1 + r.month2 + r.month3 > 0);
    return { scorecard, teamAverage: teamAvg, consistency, change, shopsAdded: base_rows.map((r) => ({ name: r.name, value: r.shopsAdded })).sort((a, b) => b.value - a.value), rampUp };
  }

  // ───────────────────────── 4. Follow-ups and pipeline ─────────────────────────
  private async followups(c: Ctx) {
    const next = `(SELECT MIN(DATE(${IST('v2.check_in_at')})) FROM visits v2 WHERE v2.company_id = v.company_id AND v2.business_id = v.business_id AND v2.check_in_at > v.check_in_at)`;
    const [due, overdue, upcoming, pipe] = await Promise.all([
      this.db.q<Row>(`SELECT v.employee_id, v.follow_up_date AS fu, ${next} AS next_day FROM visits v WHERE v.company_id = ? AND v.employee_id IN (?) AND v.business_id IS NOT NULL AND v.follow_up_date BETWEEN ? AND ? LIMIT 60000`, [c.who.companyId, c.ids, c.fromDay, c.toDay]),
      this.db.q<Row>(`SELECT v.employee_id, e.name AS emp, b.name AS shop, b.city, v.follow_up_date AS fu FROM visits v JOIN employees e ON e.id = v.employee_id JOIN businesses b ON b.id = v.business_id WHERE v.company_id = ? AND v.employee_id IN (?) AND v.follow_up_date < ? AND ${next} IS NULL ORDER BY v.follow_up_date LIMIT 5000`, [c.who.companyId, c.ids, c.today]),
      this.db.q<Row>(`SELECT v.follow_up_date AS fu, COUNT(*) AS n FROM visits v WHERE v.company_id = ? AND v.employee_id IN (?) AND v.business_id IS NOT NULL AND v.follow_up_date BETWEEN ? AND ? AND ${next} IS NULL GROUP BY fu`, [c.who.companyId, c.ids, c.today, shiftDay(c.today, 30)]),
      this.db.q<Row>(
        `SELECT b.name AS shop, e.name AS emp, v.check_in_at FROM visits v
           JOIN (SELECT business_id, MAX(check_in_at) AS m FROM visits WHERE company_id = ? AND business_id IS NOT NULL GROUP BY business_id) l ON l.business_id = v.business_id AND l.m = v.check_in_at
           JOIN businesses b ON b.id = v.business_id JOIN employees e ON e.id = v.employee_id
         WHERE v.company_id = ? AND v.employee_id IN (?) AND v.result IN ('INTERESTED', 'CALL_SCHEDULED')
           AND NOT EXISTS (SELECT 1 FROM visits o WHERE o.company_id = v.company_id AND o.business_id = v.business_id AND o.result = '${WON}') LIMIT 5000`,
        [c.who.companyId, c.who.companyId, c.ids],
      ),
    ]);
    const key = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? '').slice(0, 10));
    const stat = { onTime: 0, late: 0, missed: 0, pending: 0 };
    const perEmp = new Map<number, typeof stat>();
    for (const r of due) {
      const fu = key(r.fu), nx = key(r.next_day);
      const k: keyof typeof stat = nx ? (nx <= fu ? 'onTime' : 'late') : fu < c.today ? 'missed' : 'pending';
      stat[k]++;
      const m = perEmp.get(n(r.employee_id)) ?? { onTime: 0, late: 0, missed: 0, pending: 0 };
      m[k]++;
      perEmp.set(n(r.employee_id), m);
    }
    const age = (d: string) => Math.max(1, Math.round((new Date(c.today).getTime() - new Date(d).getTime()) / dayMs));
    const overdueAge = histogram(overdue.map((r) => age(key(r.fu))), [8, 15, 31, 61], ['1–7 d', '8–14 d', '15–30 d', '31–60 d', '60+ d']);
    const overdueByEmp = new Map<string, number>();
    overdue.forEach((r) => overdueByEmp.set(r.emp, (overdueByEmp.get(r.emp) ?? 0) + 1));
    const upMap = new Map(upcoming.map((r) => [key(r.fu), n(r.n)]));
    const pipeAge = histogram(pipe.map((r) => Math.round((Date.now() - new Date(r.check_in_at).getTime()) / dayMs)), [8, 15, 31, 61], ['0–7 d', '8–14 d', '15–30 d', '31–60 d', '60+ d']);
    return {
      status: [{ name: 'On time', value: stat.onTime }, { name: 'Late', value: stat.late }, { name: 'Missed', value: stat.missed }, { name: 'Still pending', value: stat.pending }],
      byEmployee: c.emps.map((e) => ({ name: e.name, ...(perEmp.get(e.id) ?? { onTime: 0, late: 0, missed: 0, pending: 0 }) })).filter((r) => r.onTime + r.late + r.missed + r.pending > 0),
      overdueAge, overdueByEmployee: [...overdueByEmp.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 15),
      overdueList: overdue.slice(0, 60).map((r) => ({ shop: r.shop, city: r.city, employee: r.emp, dueOn: key(r.fu), daysOverdue: age(key(r.fu)) })),
      upcoming: Array.from({ length: 31 }, (_, i) => { const d = shiftDay(c.today, i); return { date: d, value: upMap.get(d) ?? 0 }; }),
      pipelineAge: pipeAge, pipelineTotal: pipe.length,
    };
  }

  // ───────────────────────── 5. Shops and coverage ─────────────────────────
  private async coverage(c: Ctx) {
    const [shops, spread, added, perShop, overlap, gaps, cat] = await Promise.all([
      this.db.q<Row>(
        `SELECT b.id, b.name, b.city, b.category, b.pincode, MAX(v.check_in_at) AS last_visit, SUM(v.check_in_at BETWEEN ? AND ?) AS in_range
         FROM businesses b LEFT JOIN visits v ON v.company_id = b.company_id AND v.business_id = b.id AND v.employee_id IN (?)
         WHERE b.company_id = ? AND b.is_active = 1 GROUP BY b.id, b.name, b.city, b.category, b.pincode`,
        [c.from, c.to, c.ids, c.who.companyId],
      ),
      this.db.q<Row>(`SELECT ROUND(v.check_in_lat, 3) AS la, ROUND(v.check_in_lng, 3) AS lo, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v WHERE ${this.vWhere()} GROUP BY la, lo ORDER BY visits DESC LIMIT 600`, this.vParams(c)),
      this.db.q<Row>(`SELECT DATE_FORMAT(DATE_SUB(${IST('created_at')}, INTERVAL WEEKDAY(${IST('created_at')}) DAY), '%Y-%m-%d') AS week, source, COUNT(*) AS n FROM businesses WHERE company_id = ? AND created_at BETWEEN ? AND ? GROUP BY week, source ORDER BY week`, [c.who.companyId, c.from, c.to]),
      this.db.q<Row>(`SELECT b.name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders, COUNT(DISTINCT v.employee_id) AS reps FROM visits v JOIN businesses b ON b.id = v.business_id WHERE ${this.vWhere()} GROUP BY b.id, b.name`, this.vParams(c)),
      this.db.q<Row>(`SELECT v.business_id, v.check_in_at FROM visits v WHERE ${this.vWhere()} ORDER BY v.business_id, v.check_in_at LIMIT 60000`, this.vParams(c)),
      Promise.resolve(null),
      this.db.q<Row>(`SELECT COALESCE(NULLIF(b.category, ''), 'Unknown') AS name, COUNT(*) AS visits, SUM(v.result = '${WON}') AS orders FROM visits v JOIN businesses b ON b.id = v.business_id WHERE ${this.vWhere()} GROUP BY name ORDER BY visits DESC LIMIT 15`, this.vParams(c)),
    ]);
    void gaps;
    const group = (k: 'city' | 'category' | 'pincode') => {
      const m = new Map<string, { shops: number; visited: number }>();
      for (const s of shops) {
        const key = (s[k] || 'Unknown') as string;
        const g = m.get(key) ?? { shops: 0, visited: 0 };
        g.shops++;
        if (n(s.in_range) > 0) g.visited++;
        m.set(key, g);
      }
      return [...m.entries()].map(([name, g]) => ({ name, shops: g.shops, visited: g.visited, rate: pct(g.visited, g.shops) })).sort((a, b) => b.shops - a.shops).slice(0, 14);
    };
    const nowMs = Date.now();
    const sinceLast = shops.map((s) => (s.last_visit ? Math.floor((nowMs - new Date(s.last_visit).getTime()) / dayMs) : -1));
    const neglected = histogram(sinceLast.map((d) => (d < 0 ? 9999 : d)), [31, 61, 91, 9999], ['Within 30 d', '31–60 d', '61–90 d', 'Over 90 d', 'Never visited']);
    const recentlyAdded = shops.filter((s) => !s.last_visit).sort((a, b) => b.id - a.id).slice(0, 40).map((s) => ({ shop: s.name, city: s.city, category: s.category }));

    const weeks = [...new Set(added.map((r) => r.week))];
    const addedTrend = weeks.map((w) => ({ week: w, app: n(added.find((r) => r.week === w && r.source === 'APP')?.n), excel: n(added.find((r) => r.week === w && r.source === 'EXCEL')?.n), dashboard: n(added.find((r) => r.week === w && r.source === 'DASHBOARD')?.n) }));

    const gapDays: number[] = [];
    for (let i = 1; i < overlap.length; i++) if (overlap[i].business_id === overlap[i - 1].business_id) gapDays.push(Math.round((new Date(overlap[i].check_in_at).getTime() - new Date(overlap[i - 1].check_in_at).getTime()) / dayMs));

    return {
      totals: { shops: shops.length, visited: shops.filter((s) => n(s.in_range) > 0).length, never: sinceLast.filter((d) => d < 0).length },
      byCity: group('city'), byCategoryCoverage: group('category'), byPincode: group('pincode'), neglected, neverVisited: recentlyAdded,
      spread: spread.map((r) => ({ lat: n(r.la), lng: n(r.lo), visits: n(r.visits), orders: n(r.orders) })),
      addedTrend,
      visitsPerShop: histogram(perShop.map((r) => n(r.visits)), [2, 3, 4, 6], ['1', '2', '3', '4–5', '6+']),
      overVisited: perShop.filter((r) => n(r.visits) >= 4 && n(r.orders) === 0).sort((a, b) => n(b.visits) - n(a.visits)).slice(0, 15).map((r) => ({ name: r.name, value: n(r.visits) })),
      overlap: { shops: perShop.filter((r) => n(r.reps) > 1).length, top: perShop.filter((r) => n(r.reps) > 1).sort((a, b) => n(b.reps) - n(a.reps)).slice(0, 15).map((r) => ({ name: r.name, value: n(r.reps) })) },
      repeatGap: histogram(gapDays, [1, 4, 8, 15, 31, 61], ['Same day', '1–3 d', '4–7 d', '8–14 d', '15–30 d', '31–60 d', '60+ d']),
      categoryPerformance: cat.map((r) => ({ name: r.name, visits: n(r.visits), orders: n(r.orders), rate: pct(n(r.orders), n(r.visits)) })),
    };
  }

  // ───────────────────────── 6. Time and productivity ─────────────────────────
  private async time(c: Ctx) {
    const sw = 'company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ?';
    const sp: Param[] = [c.who.companyId, c.ids, c.from, c.to];
    const [sess, vsecs, durRows, byPurpose, byResult, heat, startEnd, daySess, dayVis, idle, trend] = await Promise.all([
      this.db.q<Row>(`SELECT employee_id, SUM(TIMESTAMPDIFF(SECOND, punch_in_at, COALESCE(punch_out_at, NOW()))) AS duty, SUM(moving_time_s) AS moving, SUM(stopped_time_s) AS stopped FROM work_sessions WHERE ${sw} GROUP BY employee_id`, sp),
      this.db.q<Row>(`SELECT v.employee_id, SUM(TIMESTAMPDIFF(SECOND, v.check_in_at, v.check_out_at)) AS secs, COUNT(*) AS visits FROM visits v WHERE ${this.vWhere()} GROUP BY v.employee_id`, this.vParams(c)),
      this.db.q<Row>(`SELECT v.employee_id, TIMESTAMPDIFF(MINUTE, v.check_in_at, v.check_out_at) AS m FROM visits v WHERE ${this.vWhere()} AND v.check_out_at IS NOT NULL LIMIT 60000`, this.vParams(c)),
      this.db.q<Row>(`SELECT COALESCE(v.purpose, 'OTHER') AS name, AVG(TIMESTAMPDIFF(SECOND, v.check_in_at, v.check_out_at)) / 60 AS m FROM visits v WHERE ${this.vWhere()} AND v.check_out_at IS NOT NULL GROUP BY name`, this.vParams(c)),
      this.db.q<Row>(`SELECT COALESCE(v.result, 'OTHER') AS name, AVG(TIMESTAMPDIFF(SECOND, v.check_in_at, v.check_out_at)) / 60 AS m FROM visits v WHERE ${this.vWhere()} AND v.check_out_at IS NOT NULL GROUP BY name`, this.vParams(c)),
      this.db.q<Row>(`SELECT (DAYOFWEEK(${IST('v.check_in_at')}) + 5) % 7 AS wd, HOUR(${IST('v.check_in_at')}) AS h, COUNT(*) AS visits FROM visits v WHERE ${this.vWhere()} GROUP BY wd, h`, this.vParams(c)),
      Promise.resolve(null),
      this.db.q<Row>(`SELECT employee_id, DATE(${IST('punch_in_at')}) AS d, MIN(punch_in_at) AS first_in, MAX(punch_out_at) AS last_out FROM work_sessions WHERE ${sw} GROUP BY employee_id, d`, sp),
      this.db.q<Row>(`SELECT v.employee_id, DATE(${IST('v.check_in_at')}) AS d, MIN(v.check_in_at) AS first_v, MAX(v.check_out_at) AS last_v FROM visits v WHERE ${this.vWhere()} GROUP BY v.employee_id, d`, this.vParams(c)),
      this.db.q<Row>(`SELECT s.employee_id, s.arrived_at, s.duration_s, s.address FROM stops s WHERE s.company_id = ? AND s.employee_id IN (?) AND s.arrived_at BETWEEN ? AND ? AND s.duration_s >= 1200 AND s.matched_visit_id IS NULL ORDER BY s.duration_s DESC LIMIT 3000`, [c.who.companyId, c.ids, c.from, c.to]),
      this.db.q<Row>(`SELECT DATE(${IST('punch_in_at')}) AS d, SUM(moving_time_s) AS moving, SUM(stopped_time_s) AS stopped FROM work_sessions WHERE ${sw} GROUP BY d ORDER BY d`, sp),
    ]);
    void startEnd;
    const S = new Map(sess.map((r) => [n(r.employee_id), r]));
    const Vs = new Map(vsecs.map((r) => [n(r.employee_id), r]));
    const key = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
    const daySplit = c.emps.map((e) => {
      const duty = n(S.get(e.id)?.duration ?? S.get(e.id)?.duty), moving = n(S.get(e.id)?.moving), stopped = n(S.get(e.id)?.stopped), shops = n(Vs.get(e.id)?.secs);
      const idleS = Math.max(0, stopped - shops);
      const gap = Math.max(0, duty - shops - moving - idleS);
      const h = (s: number) => r1(s / 3600);
      return { name: e.name, atShops: h(shops), travelling: h(moving), idle: h(idleS), noSignal: h(gap), dutyHours: h(duty), visits: n(Vs.get(e.id)?.visits), visitsPerHour: duty ? r1(n(Vs.get(e.id)?.visits) / (duty / 3600)) : 0, sellingShare: moving + shops > 0 ? pct(shops, moving + shops) : 0 };
    }).filter((r) => r.dutyHours > 0);

    const durBy = new Map<number, number[]>();
    for (const r of durRows) durBy.set(n(r.employee_id), [...(durBy.get(n(r.employee_id)) ?? []), Math.max(0, n(r.m))]);

    const sessMap = new Map(daySess.map((r) => [n(r.employee_id) + ':' + key(r.d), r]));
    const startGap = new Map<number, number[]>(), endGap = new Map<number, number[]>();
    for (const v of dayVis) {
      const s = sessMap.get(n(v.employee_id) + ':' + key(v.d));
      if (!s) continue;
      const a = (new Date(v.first_v).getTime() - new Date(s.first_in).getTime()) / 60000;
      if (a >= 0 && a < 600) startGap.set(n(v.employee_id), [...(startGap.get(n(v.employee_id)) ?? []), a]);
      if (s.last_out && v.last_v) {
        const b = (new Date(s.last_out).getTime() - new Date(v.last_v).getTime()) / 60000;
        if (b >= 0 && b < 600) endGap.set(n(v.employee_id), [...(endGap.get(n(v.employee_id)) ?? []), b]);
      }
    }
    const avg = (a?: number[]) => (a?.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
    const idleBy = new Map<string, number>();
    for (const r of idle) idleBy.set(c.names.get(n(r.employee_id)) ?? '?', (idleBy.get(c.names.get(n(r.employee_id)) ?? '?') ?? 0) + 1);

    return {
      daySplit,
      durationBoxes: c.emps.map((e) => ({ name: e.name, ...(quartiles(durBy.get(e.id) ?? []) ?? { min: 0, q1: 0, median: 0, q3: 0, max: 0, count: 0 }) })).filter((r) => r.count > 0),
      durationByPurpose: byPurpose.map((r) => ({ name: r.name, value: r1(n(r.m)) })), durationByResult: byResult.map((r) => ({ name: r.name, value: r1(n(r.m)) })),
      heat: heat.map((r) => ({ weekday: n(r.wd), hour: n(r.h), visits: n(r.visits) })),
      startGap: c.emps.map((e) => ({ name: e.name, value: avg(startGap.get(e.id)) })).filter((r) => r.value > 0), endGap: c.emps.map((e) => ({ name: e.name, value: avg(endGap.get(e.id)) })).filter((r) => r.value > 0),
      idleStops: { total: idle.length, byEmployee: [...idleBy.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 15), list: idle.slice(0, 30).map((r) => ({ employee: c.names.get(n(r.employee_id)), at: r.arrived_at, minutes: Math.round(n(r.duration_s) / 60), address: r.address })) },
      moveTrend: trend.map((r) => ({ date: key(r.d), moving: r1(n(r.moving) / 3600), stopped: r1(n(r.stopped) / 3600) })),
    };
  }

  // ───────────────────────── 7. Travel and distance ─────────────────────────
  private async travel(c: Ctx) {
    const sw = 'company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ?';
    const sp: Param[] = [c.who.companyId, c.ids, c.from, c.to];
    const speedFrom = new Date(Math.max(c.from.getTime(), c.to.getTime() - 14 * dayMs));
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 2, 1));
    const [perEmp, daily, vis, speed, months] = await Promise.all([
      this.db.q<Row>(`SELECT employee_id, SUM(total_distance_m) AS dist, SUM(estimated_distance_m) AS est FROM work_sessions WHERE ${sw} GROUP BY employee_id`, sp),
      this.db.q<Row>(`SELECT DATE(${IST('punch_in_at')}) AS d, SUM(total_distance_m) AS dist, SUM(estimated_distance_m) AS est FROM work_sessions WHERE ${sw} GROUP BY d ORDER BY d`, sp),
      this.db.q<Row>(`SELECT v.employee_id, COUNT(*) AS visits FROM visits v WHERE ${this.vWhere()} GROUP BY v.employee_id`, this.vParams(c)),
      this.db.q<Row>('SELECT LEAST(FLOOR(speed_mps * 3.6 / 10), 8) AS b, COUNT(*) AS n FROM location_points WHERE company_id = ? AND employee_id IN (?) AND recorded_at BETWEEN ? AND ? AND speed_mps IS NOT NULL AND is_mock = 0 GROUP BY b', [c.who.companyId, c.ids, speedFrom, c.to]),
      this.db.q<Row>(`SELECT employee_id, DATE_FORMAT(${IST('punch_in_at')}, '%Y-%m') AS m, SUM(total_distance_m) AS dist FROM work_sessions WHERE company_id = ? AND employee_id IN (?) AND punch_in_at >= ? GROUP BY employee_id, m`, [c.who.companyId, c.ids, monthStart]),
    ]);
    const key = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
    const P = new Map(perEmp.map((r) => [n(r.employee_id), r])), V = new Map(vis.map((r) => [n(r.employee_id), r]));
    const byEmployee = c.emps.map((e) => {
      const km = r1(n(P.get(e.id)?.dist) / 1000), est = r1(n(P.get(e.id)?.est) / 1000), visits = n(V.get(e.id)?.visits);
      return { name: e.name, km, estimatedKm: est, recordedKm: r1(Math.max(0, km - est)), visits, kmPerVisit: visits ? r1(km / visits) : 0 };
    }).filter((r) => r.km > 0);
    const ml = [...new Set(months.map((r) => r.m))].sort();
    const labels = ['0–10', '10–20', '20–30', '30–40', '40–50', '50–60', '60–70', '70–80', '80+'];
    return {
      byEmployee, daily: daily.map((r) => ({ date: key(r.d), km: r1(n(r.dist) / 1000), estimatedKm: r1(n(r.est) / 1000) })),
      speed: labels.map((label, i) => ({ label: label + ' km/h', value: n(speed.find((r) => n(r.b) === i)?.n) })),
      statement: { months: ml, rows: c.emps.map((e) => ({ name: e.name, code: e.employee_code, km: ml.map((m) => r1(n(months.find((r) => n(r.employee_id) === e.id && r.m === m)?.dist) / 1000)) })).filter((r) => r.km.some((x) => x > 0)) },
    };
  }

  // ───────────────────────── 8. Attendance ─────────────────────────
  private async attendance(c: Ctx, q: { team?: string; employeeId?: string }) {
    const [cal, sess] = await Promise.all([
      this.reports.attendance(c.who, c.from, c.to, { team: q.team, employeeId: q.employeeId ? Number(q.employeeId) : undefined }),
      this.db.q<Row>('SELECT employee_id, punch_in_at, punch_out_at, status, offline_punch_in, punch_in_flags FROM work_sessions WHERE company_id = ? AND employee_id IN (?) AND punch_in_at BETWEEN ? AND ?', [c.who.companyId, c.ids, c.from, c.to]),
    ]);
    const perDay = cal.days.map((d, i) => {
      const cells = cal.rows.map((r) => r.days[i].status);
      const present = cells.filter((s) => ['PRESENT', 'LATE', 'ON_DUTY'].includes(s)).length;
      const late = cells.filter((s) => s === 'LATE').length;
      return { date: d, present, late, half: cells.filter((s) => s === 'HALF_DAY').length, absent: cells.filter((s) => s === 'ABSENT').length, auto: cells.filter((s) => s === 'AUTO_PUNCH_OUT').length, lateRate: pct(late, present) };
    });
    const minutes = sess.map((s) => { const t = new Date(new Date(s.punch_in_at).getTime() + 330 * 60000); return t.getUTCHours() * 60 + t.getUTCMinutes(); });
    const hist = Array.from({ length: 12 }, (_, i) => ({ label: `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, value: 0 }));
    for (const m of minutes) { const i = Math.floor((m - 360) / 30); if (i >= 0 && i < 12) hist[i].value++; }
    const per = c.emps.map((e) => {
      const mine = sess.filter((s) => n(s.employee_id) === e.id);
      const shiftH = e.shift_start && e.shift_end ? Math.max(1, (parseInt(e.shift_end.slice(0, 2)) * 60 + parseInt(e.shift_end.slice(3)) - parseInt(e.shift_start.slice(0, 2)) * 60 - parseInt(e.shift_start.slice(3))) / 60) : 8;
      const byDay = new Map<string, number>();
      for (const s of mine) {
        const d = istDate(new Date(s.punch_in_at));
        const end = s.punch_out_at ? new Date(s.punch_out_at).getTime() : Date.now();
        byDay.set(d, (byDay.get(d) ?? 0) + Math.max(0, (end - new Date(s.punch_in_at).getTime()) / 3600000));
      }
      const days = [...byDay.values()];
      const avgH = days.length ? r1(days.reduce((a, b) => a + b, 0) / days.length) : 0;
      const outside = mine.filter((s) => { try { return JSON.parse(typeof s.punch_in_flags === 'string' ? s.punch_in_flags : JSON.stringify(s.punch_in_flags ?? [])).includes('OUTSIDE_ZONE'); } catch { return false; } }).length;
      const weekOff = [...byDay.keys()].filter((d) => !e.work_days.split(',').includes(String(weekdayOf(d)))).length;
      return { name: e.name, sessions: mine.length, workedDays: days.length, avgHours: avgH, shiftHours: r1(shiftH), diff: r1(avgH - shiftH), offline: mine.filter((s) => n(s.offline_punch_in) === 1).length, autoPunchOut: mine.filter((s) => s.status === 'AUTO_CLOSED').length, outsideZone: outside, weekOffWork: weekOff };
    }).filter((r) => r.sessions > 0);
    const payroll = cal.rows.map((r) => ({ name: r.name, code: r.employeeCode, present: r.totals.present, late: r.totals.late, halfDay: r.totals.halfDay, absent: r.totals.absent, autoPunchOut: r.totals.autoPunchOut }));
    return { calendar: { days: cal.days, rows: cal.rows.map((r) => ({ name: r.name, code: r.employeeCode, status: r.days.map((d) => d.status), totals: r.totals })) }, perDay, punchInSpread: hist, perEmployee: per, payroll };
  }

  // ───────────────────────── 9. Admin and system ─────────────────────────
  private async system(c: Ctx) {
    const [logins, admins, actions, actors, byDay, maps, imports, versions] = await Promise.all([
      this.db.q<Row>('SELECT last_login_at FROM employees e WHERE e.company_id = ? AND e.deleted_at IS NULL AND e.id IN (?)', [c.who.companyId, c.ids]),
      this.db.q<Row>("SELECT name, role, last_login_at FROM users WHERE company_id = ? AND deleted_at IS NULL AND status = 'ACTIVE' ORDER BY name LIMIT 100", [c.who.companyId]),
      this.db.q<Row>('SELECT action AS name, COUNT(*) AS value FROM audit_logs WHERE company_id = ? AND at BETWEEN ? AND ? GROUP BY action ORDER BY value DESC LIMIT 12', [c.who.companyId, c.from, c.to]),
      this.db.q<Row>("SELECT COALESCE(u.name, a.actor_type) AS name, COUNT(*) AS value FROM audit_logs a LEFT JOIN users u ON a.actor_type = 'USER' AND u.id = a.actor_id WHERE a.company_id = ? AND a.at BETWEEN ? AND ? GROUP BY name ORDER BY value DESC LIMIT 10", [c.who.companyId, c.from, c.to]),
      this.db.q<Row>(`SELECT DATE(${IST('at')}) AS d, COUNT(*) AS n FROM audit_logs WHERE company_id = ? AND at BETWEEN ? AND ? GROUP BY d ORDER BY d`, [c.who.companyId, c.from, c.to]),
      this.db.q<Row>('SELECT month, api, calls FROM maps_usage WHERE company_id = ? ORDER BY month DESC LIMIT 36', [c.who.companyId]),
      this.db.q<Row>('SELECT file_name, status, total_rows, created_count, JSON_LENGTH(skipped) AS skipped, created_at FROM business_imports WHERE company_id = ? ORDER BY id DESC LIMIT 20', [c.who.companyId]),
      this.db.q<Row>('SELECT COALESCE(app_version, \'Unknown\') AS name, COUNT(*) AS value FROM devices WHERE company_id = ? AND is_active = 1 AND employee_id IN (?) GROUP BY name ORDER BY value DESC LIMIT 10', [c.who.companyId, c.ids]),
    ]);
    const key = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
    const ageD = (d: unknown) => (d ? Math.floor((Date.now() - new Date(d as string).getTime()) / dayMs) : -1);
    const buckets = [{ name: 'Today', value: 0 }, { name: 'Last 7 days', value: 0 }, { name: 'Last 30 days', value: 0 }, { name: 'Over 30 days', value: 0 }, { name: 'Never', value: 0 }];
    for (const l of logins) { const a = ageD(l.last_login_at); buckets[a < 0 ? 4 : a < 1 ? 0 : a < 8 ? 1 : a < 31 ? 2 : 3].value++; }
    const months = [...new Set(maps.map((r) => r.month))].sort().slice(-6);
    return {
      employeeLogins: buckets, admins: admins.map((r) => ({ name: r.name, role: r.role, lastLoginAt: r.last_login_at, daysAgo: ageD(r.last_login_at) })),
      adminActions: actions.map((r) => ({ name: r.name, value: n(r.value) })), adminActors: actors.map((r) => ({ name: r.name, value: n(r.value) })), adminByDay: byDay.map((r) => ({ date: key(r.d), value: n(r.n) })),
      mapsUsage: months.map((m) => ({ month: m, calls: maps.filter((r) => r.month === m).reduce((a, r) => a + n(r.calls), 0) })),
      imports: imports.map((r) => ({ file: r.file_name, status: r.status, rows: n(r.total_rows), created: n(r.created_count), skipped: n(r.skipped), at: r.created_at })),
      appVersions: versions.map((r) => ({ name: r.name, value: n(r.value) })),
    };
  }
}

@Dashboard()
@Controller('admin/analytics')
export class AnalyticsController {
  constructor(private readonly svc: AnalyticsService) {}

  @Get(':page')
  page(@Auth() who: AdminPrincipal, @RouteParam('page') page: string, @Query() q: AnalyticsQuery) {
    return this.svc.run(page, who, q);
  }
}

@Module({ imports: [ReportsModule], controllers: [AnalyticsController], providers: [AnalyticsService] })
export class AnalyticsModule {}
