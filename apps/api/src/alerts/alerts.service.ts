import { Injectable, Logger } from '@nestjs/common';
import type { AlertSeverity, AlertStatus, AlertType } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError, notFound } from '../common/errors';
import { decodeCursor, encodeCursor, pageNo, parseJson, sid } from '../common/ids';
import { iso } from '../common/time';
import { WsHub } from '../live/ws.hub';
import type { AdminPrincipal } from '../auth/auth.types';
import { scopeClause } from '../common/scope';

interface AlertRow {
  id: number;
  company_id: number;
  employee_id: number;
  session_id: number | null;
  type: string;
  severity: string;
  message: string;
  data: unknown;
  status: string;
  acknowledged_by: number | null;
  acknowledged_at: Date | null;
  resolved_at: Date | null;
  resolution_note: string | null;
  created_at: Date;
  employee_name?: string;
  employee_code?: string;
}

export interface RaiseAlert {
  companyId: number;
  employeeId: number;
  sessionId?: number | null;
  type: AlertType;
  severity: AlertSeverity;
  message: string;
  dedupeKey: string;
  data?: Record<string, unknown>;
}

@Injectable()
export class AlertsService {
  private readonly log = new Logger('Alerts');

  private readonly listeners: Array<(a: { companyId: number; employeeId: number; type: string; severity: string; message: string; employeeName: string }) => void> = [];

  constructor(private readonly db: DbService, private readonly hub: WsHub) {}

  onRaised(fn: (a: { companyId: number; employeeId: number; type: string; severity: string; message: string; employeeName: string }) => void) {
    this.listeners.push(fn);
  }

  view(a: AlertRow) {
    return {
      id: String(a.id),
      employeeId: String(a.employee_id),
      employeeName: a.employee_name ?? null,
      employeeCode: a.employee_code ?? null,
      sessionId: sid(a.session_id),
      type: a.type,
      severity: a.severity,
      message: a.message,
      data: parseJson<Record<string, unknown>>(a.data, {}),
      status: a.status,
      acknowledgedBy: sid(a.acknowledged_by),
      acknowledgedAt: iso(a.acknowledged_at),
      resolvedAt: iso(a.resolved_at),
      resolutionNote: a.resolution_note,
      createdAt: iso(a.created_at),
    };
  }

  async raise(a: RaiseAlert): Promise<boolean> {
    try {
      const r = await this.db.exec(
        'INSERT IGNORE INTO alerts (company_id, employee_id, session_id, type, severity, message, data, dedupe_key) VALUES (?,?,?,?,?,?,?,?)',
        [a.companyId, a.employeeId, a.sessionId ?? null, a.type, a.severity, a.message.slice(0, 255), JSON.stringify(a.data ?? {}), a.dedupeKey],
      );
      if (r.affectedRows !== 1) return false;
      const row = await this.db.one<AlertRow>('SELECT a.*, e.name AS employee_name, e.employee_code FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE a.id = ?', [r.insertId]);
      if (row) {
        this.hub.emit(a.companyId, a.employeeId, 'alert.created', this.view(row));
        this.listeners.forEach((fn) => fn({ companyId: a.companyId, employeeId: a.employeeId, type: a.type, severity: a.severity, message: a.message, employeeName: row.employee_name ?? '' }));
      }
      return true;
    } catch (e) {
      this.log.error('Could not raise alert ' + a.type + ': ' + (e as Error).message);
      return false;
    }
  }

  async resolveByKeys(companyId: number, keys: string[], note = 'Condition cleared') {
    if (!keys.length) return;
    const rows = await this.db.q<AlertRow>("SELECT * FROM alerts WHERE company_id = ? AND dedupe_key IN (?) AND status <> 'RESOLVED'", [companyId, keys]);
    if (!rows.length) return;
    await this.db.exec("UPDATE alerts SET status = 'RESOLVED', resolved_at = NOW(3), resolution_note = ? WHERE id IN (?)", [note, rows.map((r) => r.id)]);
    for (const r of rows) this.hub.emit(companyId, r.employee_id, 'alert.updated', { ...this.view(r), status: 'RESOLVED' });
  }

  async openKeys(companyId: number, prefix: string): Promise<string[]> {
    const rows = await this.db.q<{ dedupe_key: string }>("SELECT dedupe_key FROM alerts WHERE company_id = ? AND status <> 'RESOLVED' AND dedupe_key LIKE ?", [companyId, prefix + '%']);
    return rows.map((r) => r.dedupe_key);
  }

  async list(who: AdminPrincipal, f: { status?: AlertStatus; type?: string; severity?: string; employeeId?: number; cursor?: string; page?: string; limit: number }) {
    const scope = scopeClause(who, 'e');
    const where = ['a.company_id = ?', scope.sql];
    const params: Array<string | number> = [who.companyId, ...scope.params];
    if (f.status) (where.push('a.status = ?'), params.push(f.status));
    if (f.type) (where.push('a.type = ?'), params.push(f.type));
    if (f.severity) (where.push('a.severity = ?'), params.push(f.severity));
    if (f.employeeId) (where.push('a.employee_id = ?'), params.push(f.employeeId));
    const page = pageNo(f.page);
    if (page) {
      const total = Number((await this.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE ${where.join(' AND ')}`, params))?.n ?? 0);
      const rows = await this.db.q<AlertRow>(
        `SELECT a.*, e.name AS employee_name, e.employee_code FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
        [...params, f.limit, (page - 1) * f.limit],
      );
      return { items: rows.map((r) => this.view(r)), nextCursor: null, total, page };
    }
    const cur = decodeCursor(f.cursor);
    if (cur) (where.push('a.id < ?'), params.push(cur));
    const rows = await this.db.q<AlertRow>(
      `SELECT a.*, e.name AS employee_name, e.employee_code FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ?`,
      [...params, f.limit + 1],
    );
    const more = rows.length > f.limit;
    const items = rows.slice(0, f.limit).map((r) => this.view(r));
    return { items, nextCursor: more ? encodeCursor(rows[f.limit - 1].id) : null };
  }

  async update(who: AdminPrincipal, id: number, status: 'ACKNOWLEDGED' | 'RESOLVED', note?: string) {
    const scope = scopeClause(who, 'e');
    const row = await this.db.one<AlertRow>(`SELECT a.* FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE a.id = ? AND a.company_id = ? AND ${scope.sql}`, [id, who.companyId, ...scope.params]);
    if (!row) throw notFound('Alert');
    if (row.status === 'RESOLVED') throw new AppError('CONFLICT', 'This alert is already resolved');
    if (status === 'ACKNOWLEDGED') {
      await this.db.exec("UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = ?, acknowledged_at = NOW(3), resolution_note = COALESCE(?, resolution_note) WHERE id = ?", [who.id, note ?? null, id]);
    } else {
      await this.db.exec("UPDATE alerts SET status = 'RESOLVED', resolved_at = NOW(3), acknowledged_by = COALESCE(acknowledged_by, ?), acknowledged_at = COALESCE(acknowledged_at, NOW(3)), resolution_note = ? WHERE id = ?", [who.id, note ?? null, id]);
    }
    const updated = await this.db.one<AlertRow>('SELECT a.*, e.name AS employee_name, e.employee_code FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE a.id = ?', [id]);
    const v = this.view(updated as AlertRow);
    this.hub.emit(who.companyId, row.employee_id, 'alert.updated', v);
    return v;
  }

  async openCount(who: AdminPrincipal): Promise<number> {
    const scope = scopeClause(who, 'e');
    const r = await this.db.one<{ c: number }>(`SELECT COUNT(*) AS c FROM alerts a JOIN employees e ON e.id = a.employee_id WHERE a.company_id = ? AND a.status <> 'RESOLVED' AND ${scope.sql}`, [who.companyId, ...scope.params]);
    return Number(r?.c ?? 0);
  }
}
