import { Controller, Get, HttpCode, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Body } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { LIMITS, VISIT_OUTCOMES } from '@fieldtrack/shared';
import { Auth, Dashboard, Meta, Mobile, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal, EmployeePrincipal } from '../auth/auth.types';
import { pageLimit, parseId } from '../common/ids';
import { paged } from '../common/http';
import { parseDateRange } from '../common/time';
import { parseForm } from '../attendance/attendance.schemas';
import { checkInSchema, checkOutSchema, VisitsService } from './visits.service';

const upload = FileInterceptor('photo', { limits: { fileSize: LIMITS.maxUploadBytes, files: 1, fields: 20, fieldSize: 16 * 1024 } });

class VisitQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Matches(/^\d+$/) employeeId?: string;
  @IsOptional() @Matches(/^\d+$/) clientId?: string;
  @IsOptional() @IsIn(VISIT_OUTCOMES) outcome?: string;
  @IsOptional() @IsIn(['true', 'false']) flagged?: string;
  @IsOptional() @IsString() cursor?: string;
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

  @Mobile() @Get('mobile/visits')
  mine(@Auth() who: EmployeePrincipal, @Query('sessionId') sessionId?: string) {
    return this.visits.mine(who, sessionId ? parseId(sessionId, 'sessionId') : undefined);
  }

  @Dashboard() @Get('admin/visits')
  async list(@Auth() who: AdminPrincipal, @Query() q: VisitQuery) {
    const r = parseDateRange(q.from, q.to, LIMITS.maxDetailRangeDays, 7);
    return paged(
      await this.visits.list(who, {
        from: r.from, to: r.to, employeeId: q.employeeId ? Number(q.employeeId) : undefined, clientId: q.clientId ? Number(q.clientId) : undefined,
        outcome: q.outcome, flagged: q.flagged === 'true', cursor: q.cursor, limit: pageLimit(q.limit),
      }),
    );
  }
}
