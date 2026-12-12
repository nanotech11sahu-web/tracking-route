import { Controller, Get, HttpCode, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import { FileInterceptor } from '@nestjs/platform-express';
import { Body } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { LIMITS, VISIT_OUTCOMES, VISIT_PURPOSE_LABELS, VISIT_PURPOSES, VISIT_RESULT_LABELS, VISIT_RESULTS, type VisitPurpose, type VisitResult } from '@fieldtrack/shared';
import { Auth, Dashboard, Meta, Mobile, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal, EmployeePrincipal } from '../auth/auth.types';
import { pageLimit, parseId } from '../common/ids';
import { paged } from '../common/http';
import { parseDateRange } from '../common/time';
import { parseForm } from '../attendance/attendance.schemas';
import { checkInSchema, checkOutSchema, endSchema, startSchema, VisitFilter, VisitsService } from './visits.service';

const upload = FileInterceptor('photo', { limits: { fileSize: LIMITS.maxUploadBytes, files: 1, fields: 20, fieldSize: 16 * 1024 } });

class VisitQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Matches(/^\d+$/) employeeId?: string;
  @IsOptional() @Matches(/^\d+$/) clientId?: string;
  @IsOptional() @IsIn(VISIT_OUTCOMES) outcome?: string;
  @IsOptional() @Matches(/^\d+$/) businessId?: string;
  @IsOptional() @IsIn(VISIT_PURPOSES) purpose?: string;
  @IsOptional() @IsIn(VISIT_RESULTS) result?: string;
  @IsOptional() @IsString() team?: string;
  @IsOptional() @IsIn(['open', 'closed']) state?: 'open' | 'closed';
  @IsOptional() @IsIn(['due', 'upcoming', 'any']) followUp?: 'due' | 'upcoming' | 'any';
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsIn(['true', 'false']) includeOld?: string;
  @IsOptional() @IsIn(['true', 'false']) flagged?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() limit?: string;
}

@Controller()
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Mobile() @Post('mobile/visits/check-in') @HttpCode(200) @UseInterceptors(upload)
  checkIn(@Auth() who: EmployeePrincipal, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: ReqMeta) {
    return this.visits.checkIn(who, parseForm(checkInSchema, body), file?.buffer, meta);
  }

  @Mobile() @Post('mobile/visits/:id/check-out') @HttpCode(200) @UseInterceptors(upload)
  checkOut(@Auth() who: EmployeePrincipal, @Param('id') id: string, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: ReqMeta) {
    return this.visits.checkOut(who, parseId(id), parseForm(checkOutSchema, body), file?.buffer, meta);
  }

  /** New flow: search the business, then check in there with a photo and the purpose. */
  @Mobile() @Post('mobile/visits/start') @HttpCode(200) @UseInterceptors(upload)
  start(@Auth() who: EmployeePrincipal, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: ReqMeta) {
    return this.visits.start(who, parseForm(startSchema, body), file?.buffer, meta);
  }

  /** New flow: check out with the result, remarks and follow-up date. */
  @Mobile() @Post('mobile/visits/:id/end') @HttpCode(200) @UseInterceptors(FileInterceptor('none', { limits: { files: 0, fields: 20, fieldSize: 16 * 1024 } }))
  end(@Auth() who: EmployeePrincipal, @Param('id') id: string, @Body() body: unknown, @Meta() meta: ReqMeta) {
    return this.visits.end(who, parseId(id), parseForm(endSchema, body), meta);
  }

  @Mobile() @Get('mobile/visits/current')
  async current(@Auth() who: EmployeePrincipal) {
    const v = await this.visits.openVisit(who.companyId, who.id);
    return { visit: v ? this.visits.view(v) : null };
  }

  @Mobile() @Get('mobile/visits')
  mine(@Auth() who: EmployeePrincipal, @Query('sessionId') sessionId?: string) {
    return this.visits.mine(who, sessionId ? parseId(sessionId, 'sessionId') : undefined);
  }

  private filter(q: VisitQuery, maxDays: number): VisitFilter {
    const r = parseDateRange(q.from, q.to, maxDays, 7);
    return {
      from: r.from, to: r.to, employeeId: q.employeeId ? Number(q.employeeId) : undefined, clientId: q.clientId ? Number(q.clientId) : undefined, businessId: q.businessId ? Number(q.businessId) : undefined,
      outcome: q.outcome, purpose: q.purpose, result: q.result, team: q.team || undefined, state: q.state, followUp: q.followUp, search: q.search?.slice(0, 80) || undefined,
      flagged: q.flagged === 'true', includeOld: q.includeOld === 'true' || !!q.outcome || !!q.clientId, cursor: q.cursor, page: q.page, limit: pageLimit(q.limit),
    };
  }

  @Dashboard() @Get('admin/visits')
  async list(@Auth() who: AdminPrincipal, @Query() q: VisitQuery) {
    return paged(await this.visits.list(who, this.filter(q, LIMITS.maxReportRangeDays)));
  }

  @Dashboard() @Get('admin/visits/export.xlsx')
  async export(@Auth() who: AdminPrincipal, @Query() q: VisitQuery, @Res() res: Response) {
    const rows = await this.visits.exportRows(who, { ...this.filter(q, LIMITS.maxReportRangeDays), cursor: undefined });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Visits', { views: [{ state: 'frozen', ySplit: 1 }] });
    const t = (s: string | null) => (s ? new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : '');
    const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');
    const mins = (sec: number | null) => (sec === null ? '' : Math.round(sec / 60));
    ws.columns = [
      { header: 'Visit date', key: 'date', width: 12 }, { header: 'Employee code', key: 'code', width: 14 }, { header: 'Employee name', key: 'emp', width: 22 },
      { header: 'Business', key: 'biz', width: 28 }, { header: 'Contact', key: 'contact', width: 20 }, { header: 'Mobile', key: 'mobile', width: 13 },
      { header: 'Check-in time', key: 'in', width: 13 }, { header: 'Check-in address', key: 'inAddr', width: 40 }, { header: 'Check-in GPS', key: 'inGps', width: 22 },
      { header: 'Purpose', key: 'purpose', width: 20 }, { header: 'Check-out time', key: 'out', width: 13 }, { header: 'Check-out GPS', key: 'outGps', width: 22 },
      { header: 'Duration (min)', key: 'dur', width: 14 }, { header: 'Result', key: 'result', width: 20 }, { header: 'Follow-up date', key: 'fu', width: 14 },
      { header: 'Remarks', key: 'remarks', width: 40 }, { header: 'Flags', key: 'flags', width: 24 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const v of rows) {
      ws.addRow({
        date: d(v.checkInAt), code: v.employeeCode, emp: v.employeeName, biz: v.businessName ?? v.clientName, contact: v.businessContact ?? '', mobile: v.businessMobile ?? '',
        in: t(v.checkInAt), inAddr: v.checkInAddress ?? '', inGps: `${v.checkInLat}, ${v.checkInLng}`, purpose: v.purpose ? VISIT_PURPOSE_LABELS[v.purpose as VisitPurpose] ?? v.purpose : '',
        out: t(v.checkOutAt), outGps: v.checkOutLat !== null ? `${v.checkOutLat}, ${v.checkOutLng}` : '', dur: mins(v.durationS),
        result: v.result ? VISIT_RESULT_LABELS[v.result as VisitResult] ?? v.result : v.outcome ?? (v.open ? 'In progress' : ''), fu: v.followUpDate ?? '', remarks: v.remarks ?? '', flags: v.flags.join(', '),
      });
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="visits-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }
}
