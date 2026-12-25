import { Injectable, OnModuleInit } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { hhmmToMinutes, istDate, istDayStart, istMinutesOfDay, istWeekday } from '../common/time';
import { SchedulerService } from '../jobs/scheduler.service';
import { IdempotencyService } from '../infra/idempotency.service';
import { SettingsService } from '../settings/settings.service';
import { AlertsService } from '../alerts/alerts.service';
import { LiveService } from '../live/live.service';
import { FileService } from '../files/file.service';
import { Migrator } from '../db/migrator';
import { AttendanceService } from '../attendance/attendance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SessionProcessor } from './session-processor.service';
import { CompanyAccessService } from '../tenancy/company-access.service';

const AUTO_CLOSE_GRACE_MIN = 15;
const STALE_SESSION_HOURS = 20;

@Injectable()
export class RulesService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly scheduler: SchedulerService,
    private readonly settings: SettingsService,
    private readonly alerts: AlertsService,
    private readonly live: LiveService,
    private readonly idem: IdempotencyService,
    private readonly files: FileService,
    private readonly attendance: AttendanceService,
    private readonly push: NotificationsService,
    private readonly processor: SessionProcessor,
    private readonly access: CompanyAccessService,
  ) {}

  onModuleInit() {
    this.scheduler.register({ name: 'alerts.rules', everySec: 60, run: () => this.alertRules() });
    this.scheduler.register({ name: 'sessions.auto_close', everySec: 300, run: () => this.autoClose() });
    this.scheduler.register({ name: 'sessions.recompute', everySec: 120, run: () => this.recompute() });
    this.scheduler.register({ name: 'partitions.ensure', everySec: 86400, run: () => new Migrator(this.db).ensureFuturePartitions(2) });
    this.scheduler.register({ name: 'retention.cleanup', everySec: 86400 * 7, run: () => this.retention() });
    this.scheduler.register({ name: 'maintenance.daily', everySec: 86400, run: () => this.daily() });
  }

  private async companies() {
    return (await this.db.q<{ id: number }>("SELECT id FROM companies WHERE status = 'ACTIVE' AND deleted_at IS NULL")).map((r) => Number(r.id));
  }

  async alertRules() {
    let raised = 0;
    for (const companyId of await this.companies()) {
      if (!(await this.access.allowed(companyId))) continue;
      const cfg = await this.settings.get(companyId);
      const open = await this.db.q<{ id: number; employee_id: number; punch_in_at: Date; punch_in_received_at: Date; last_point_at: Date | null; last_seen_at: Date | null }>(
        `SELECT s.id, s.employee_id, s.punch_in_at, s.punch_in_received_at, s.last_point_at, d.last_seen_at FROM work_sessions s
         LEFT JOIN devices d ON d.employee_id = s.employee_id AND d.is_active = 1 WHERE s.company_id = ? AND s.status = 'OPEN'`,
        [companyId],
      );
      const states = await this.live.all(companyId);
      const cutoff = Date.now() - cfg.noSignalMinutes * 60000;
      for (const s of open) {
        const l = states.get(String(s.employee_id));
        const lastSignal = Math.max(
          s.last_point_at ? new Date(s.last_point_at).getTime() : 0,
          new Date(s.punch_in_received_at).getTime(),
          l?.lastHeartbeatAt ? new Date(l.lastHeartbeatAt).getTime() : 0,
        );
        if (lastSignal < cutoff) {
          const mins = Math.round((Date.now() - lastSignal) / 60000);
          if (await this.alerts.raise({ companyId, employeeId: s.employee_id, sessionId: s.id, type: 'NO_SIGNAL', severity: 'CRITICAL', message: `No location or heartbeat for ${mins} min while on duty`, dedupeKey: 'NO_SIGNAL:' + s.id, data: { lastSignalAt: new Date(lastSignal).toISOString() } })) raised++;
          if (l && l.status !== 'OFFLINE' && l.status !== 'GPS_OFF') await this.live.patch(companyId, s.employee_id, { status: 'OFFLINE' });
        }
      }
      raised += await this.noPunchIn(companyId, cfg.shiftStart);
    }
    return { raised };
  }

  private async noPunchIn(companyId: number, defaultShift: string): Promise<number> {
    const nowMin = istMinutesOfDay();
    const weekday = String(istWeekday());
    const day = istDate();
    const emps = await this.db.q<{ id: number; name: string; shift_start: string | null; work_days: string }>(
      `SELECT e.id, e.name, e.shift_start, e.work_days FROM employees e WHERE e.company_id = ? AND e.status = 'ACTIVE' AND e.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM work_sessions s WHERE s.employee_id = e.id AND s.punch_in_at >= ?)`,
      [companyId, istDayStart()],
    );
    let n = 0;
    for (const e of emps) {
      if (!e.work_days.split(',').includes(weekday)) continue;
      const start = hhmmToMinutes(e.shift_start ?? defaultShift);
      if (nowMin < start + 30) continue;
      if (await this.alerts.raise({ companyId, employeeId: e.id, type: 'NO_PUNCH_IN', severity: 'WARNING', message: `${e.name} has not punched in (shift ${e.shift_start ?? defaultShift})`, dedupeKey: `NO_PUNCH_IN:${e.id}:${new Date(istDayStart()).toISOString().slice(0, 10)}`, data: { day } })) n++;
    }
    return n;
  }

  async autoClose() {
    let closed = 0;
    for (const companyId of await this.companies()) {
      const cfg = await this.settings.get(companyId);
      const pastCutoff = istMinutesOfDay() >= hhmmToMinutes(cfg.autoPunchOutAt) + AUTO_CLOSE_GRACE_MIN;
      const rows = await this.db.q<{ id: number; employee_id: number; punch_in_at: Date }>("SELECT id, employee_id, punch_in_at FROM work_sessions WHERE company_id = ? AND status = 'OPEN'", [companyId]);
      for (const s of rows) {
        const startedToday = new Date(s.punch_in_at) >= istDayStart();
        const stale = Date.now() - new Date(s.punch_in_at).getTime() > STALE_SESSION_HOURS * 3600000;
        if (!(stale || (pastCutoff && startedToday) || !startedToday)) continue;
        const r = await this.db.exec("UPDATE work_sessions SET status = 'AUTO_CLOSED', punch_out_at = NOW(3), punch_out_reason = ? WHERE id = ? AND status = 'OPEN'", [stale || !startedToday ? 'AUTO_STALE' : 'AUTO_SHIFT_END', s.id]);
        if (r.affectedRows !== 1) continue;
        await this.attendance.afterClose(companyId, s.employee_id, s.id);
        await this.push.toEmployee(s.employee_id, 'FORCE_PUNCH_OUT', { sessionId: String(s.id), reason: 'AUTO_SHIFT_END' });
        await this.alerts.raise({ companyId, employeeId: s.employee_id, sessionId: s.id, type: 'AUTO_PUNCH_OUT', severity: 'INFO', message: 'Session closed automatically after shift end', dedupeKey: 'AUTO:' + s.id });
        closed++;
      }
    }
    return { closed };
  }

  async recompute() {
    const rows = await this.db.q<{ id: number }>('SELECT id FROM work_sessions WHERE needs_recompute = 1 LIMIT 50');
    for (const r of rows) this.processor.schedule(Number(r.id), 0);
    return { queued: rows.length };
  }

  async retention() {
    const out: string[] = [];
    for (const companyId of await this.companies()) {
      const cfg = await this.settings.get(companyId);
      const cutoff = new Date(Date.now() - cfg.retentionMonths * 31 * 86400000);
      const old = await this.db.q<{ id: number; punch_in_selfie_id: string | null; punch_out_selfie_id: string | null }>(
        'SELECT id, punch_in_selfie_id, punch_out_selfie_id FROM work_sessions WHERE company_id = ? AND punch_in_at < ? AND (punch_in_selfie_id IS NOT NULL OR punch_out_selfie_id IS NOT NULL) LIMIT 500',
        [companyId, cutoff],
      );
      for (const s of old) {
        if (s.punch_in_selfie_id) await this.files.delete(s.punch_in_selfie_id);
        if (s.punch_out_selfie_id) await this.files.delete(s.punch_out_selfie_id);
        await this.db.exec('UPDATE work_sessions SET punch_in_selfie_id = NULL, punch_out_selfie_id = NULL WHERE id = ?', [s.id]);
      }
      if (old.length) out.push(`company ${companyId}: removed selfies of ${old.length} sessions`);
    }
    // Partitions hold every company's points, so the longest retention of all of them counts, paused ones included.
    const all = (await this.db.q<{ id: number }>('SELECT id FROM companies WHERE deleted_at IS NULL')).map((r) => Number(r.id));
    const months = Math.max(...(await Promise.all(all.map(async (c) => (await this.settings.get(c)).retentionMonths))), 1);
    out.push(...(await new Migrator(this.db).dropPartitionsOlderThan(months)).map((p) => 'dropped ' + p));
    return out;
  }

  async daily() {
    const idem = await this.idem.purgeExpired();
    const tokens = (await this.db.exec('DELETE FROM refresh_tokens WHERE expires_at < NOW(3) - INTERVAL 7 DAY')).affectedRows;
    const devices = (await this.db.exec('DELETE FROM devices WHERE is_active = 0 AND unbound_at < NOW(3) - INTERVAL 180 DAY')).affectedRows;
    return { idempotencyKeys: idem, refreshTokens: tokens, staleDevices: devices };
  }
}
