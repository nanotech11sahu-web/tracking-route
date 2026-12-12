import { Controller, Get, Injectable, Module, OnModuleInit, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { LIMITS } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError, notFound } from '../common/errors';
import { parseId } from '../common/ids';
import { istDate, parseDateRange } from '../common/time';
import { Auth, Dashboard, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { JobRunner } from '../jobs/job-runner';
import { SchedulerService } from '../jobs/scheduler.service';
import { WsHub } from '../live/ws.hub';
import { REPORT_TYPES, ReportsService, ReportType } from './reports.service';

const BACKGROUND_ROWS = 2000;

class ReportQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() @MaxLength(60) team?: string;
  @IsOptional() @Matches(/^\d+$/) employeeId?: string;
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
}

class MonthQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsString() @MaxLength(60) team?: string;
}

@Injectable()
export class ReportsJobs implements OnModuleInit {
  constructor(private readonly scheduler: SchedulerService, private readonly reports: ReportsService, private readonly db: DbService) {}
  onModuleInit() {
    this.scheduler.register({
      name: 'reports.daily_rollup',
      everySec: 3600,
      run: async () => {
        const ist = new Date(Date.now() + 5.5 * 3600000);
        if (ist.getUTCHours() * 60 + ist.getUTCMinutes() < 30) return { skipped: 'before 00:30 IST' };
        const yesterday = istDate(new Date(Date.now() - 86400000));
        const done = await this.db.one('SELECT 1 AS x FROM daily_summaries WHERE day = ? LIMIT 1', [yesterday]);
        if (done) return { skipped: 'done' };
        return { rows: await this.reports.rollup(yesterday) };
      },
    });
    this.scheduler.register({ name: 'reports.exports_cleanup', everySec: 86400, run: async () => (await this.db.exec('DELETE FROM report_exports WHERE expires_at < NOW(3)')).affectedRows });
  }
}

@Dashboard()
@Controller('admin')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly db: DbService,
    private readonly jobs: JobRunner,
    private readonly hub: WsHub,
    private readonly audit: AuditService,
  ) {}

  private type(t: string): ReportType {
    if (!REPORT_TYPES.includes(t as ReportType)) throw notFound('Report');
    return t as ReportType;
  }

  @Get('attendance')
  attendanceMonth(@Auth() who: AdminPrincipal, @Query() q: MonthQuery) {
    const month = q.month ?? istDate().slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const r = parseDateRange(`${month}-01`, `${month}-${String(last).padStart(2, '0')}`, 31);
    return this.reports.attendance(who, r.from, r.to, { team: q.team });
  }

  @Get('reports/:type')
  report(@Auth() who: AdminPrincipal, @Param('type') t: string, @Query() q: ReportQuery) {
    const r = parseDateRange(q.from, q.to, LIMITS.maxReportRangeDays, 7);
    return this.reports.run(this.type(t), who, r.from, r.to, { team: q.team, employeeId: q.employeeId ? Number(q.employeeId) : undefined });
  }

  @Get('reports/:type/export')
  async export(@Auth() who: AdminPrincipal, @Param('type') t: string, @Query() q: ReportQuery, @Meta() meta: ReqMeta, @Res({ passthrough: true }) res: Response) {
    const type = this.type(t);
    const format = q.format ?? 'csv';
    const r = parseDateRange(q.from, q.to, LIMITS.maxReportRangeDays, 7);
    const f = { team: q.team, employeeId: q.employeeId ? Number(q.employeeId) : undefined };
    const days = Math.ceil((r.to.getTime() - r.from.getTime()) / 86400000);
    const [{ n }] = await this.db.q<{ n: number }>('SELECT COUNT(*) AS n FROM employees WHERE company_id = ? AND deleted_at IS NULL', [who.companyId]);
    const name = `pmc-smart-track-${type}-${istDate(r.from)}-to-${istDate(r.to)}.${format}`;
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'report.export', entity: 'report', entityId: type, after: { format, from: q.from, to: q.to }, ...meta });
    if (Number(n) * (type === 'daily' ? days : 1) <= BACKGROUND_ROWS) {
      const file = await this.reports.render(format, type, await this.reports.run(type, who, r.from, r.to, f));
      res.setHeader('Content-Type', file.mime);
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.end(file.buffer);
      return;
    }
    const job = await this.db.exec('INSERT INTO report_exports (company_id, user_id, report, format, params, file_name, expires_at) VALUES (?,?,?,?,?,?,NOW(3) + INTERVAL 1 DAY)', [
      who.companyId, who.id, type, format, JSON.stringify({ from: q.from, to: q.to, ...f }), name,
    ]);
    const id = job.insertId;
    this.jobs.enqueue('export:' + id, async () => {
      try {
        const file = await this.reports.render(format, type, await this.reports.run(type, who, r.from, r.to, f));
        await this.db.exec("UPDATE report_exports SET status = 'READY', content = ?, row_count = ? WHERE id = ?", [file.buffer, file.rows, id]);
        this.hub.emit(who.companyId, null, 'export.ready', { exportId: String(id), userId: String(who.id), fileName: name, status: 'READY' });
      } catch (e) {
        await this.db.exec("UPDATE report_exports SET status = 'FAILED', error = ? WHERE id = ?", [(e as Error).message.slice(0, 255), id]);
        this.hub.emit(who.companyId, null, 'export.ready', { exportId: String(id), userId: String(who.id), fileName: name, status: 'FAILED' });
      }
    });
    res.status(202);
    return { exportId: String(id), status: 'PENDING', fileName: name };
  }

  @Get('exports/:id')
  async exportStatus(@Auth() who: AdminPrincipal, @Param('id') id: string) {
    const row = await this.db.one<{ id: number; status: string; file_name: string; row_count: number | null; error: string | null }>('SELECT id, status, file_name, row_count, error FROM report_exports WHERE id = ? AND company_id = ? AND user_id = ?', [parseId(id), who.companyId, who.id]);
    if (!row) throw notFound('Export');
    return { exportId: String(row.id), status: row.status, fileName: row.file_name, rows: row.row_count, error: row.error };
  }

  @Get('exports/:id/download')
  async download(@Auth() who: AdminPrincipal, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const row = await this.db.one<{ status: string; file_name: string; content: Buffer | null; format: string }>('SELECT status, file_name, content, format FROM report_exports WHERE id = ? AND company_id = ? AND user_id = ?', [parseId(id), who.companyId, who.id]);
    if (!row) throw notFound('Export');
    if (row.status !== 'READY' || !row.content) throw new AppError('CONFLICT', 'This export is not ready yet');
    res.setHeader('Content-Type', row.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${row.file_name}"`);
    res.end(row.content);
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService, ReportsJobs], exports: [ReportsService] })
export class ReportsModule {}
