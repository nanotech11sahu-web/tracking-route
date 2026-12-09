import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { LIMITS } from '@fieldtrack/shared';
import { Auth, Dashboard, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { pageLimit, parseId } from '../common/ids';
import { Envelope } from '../common/http';
import { parseDateRange } from '../common/time';
import { AttendanceService } from './attendance.service';

class RangeQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}

class RouteQuery {
  @IsOptional() @IsIn(['true', 'false']) simplify?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @IsString() limit?: string;
}

@Dashboard()
@Controller('admin')
export class AdminAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('employees/:id/sessions')
  sessions(@Auth() who: AdminPrincipal, @Param('id') id: string, @Query() q: RangeQuery) {
    const r = parseDateRange(q.from, q.to, LIMITS.maxDetailRangeDays, 7);
    return this.attendance.employeeSessions(who, parseId(id), r.from, r.to);
  }

  @Get('sessions/:id')
  detail(@Auth() who: AdminPrincipal, @Param('id') id: string) {
    return this.attendance.detail(who, parseId(id));
  }

  @Get('sessions/:id/route')
  async route(@Auth() who: AdminPrincipal, @Param('id') id: string, @Query() q: RouteQuery) {
    if (q.simplify === 'false') {
      const r = await this.attendance.route(who, parseId(id), false, q.cursor, pageLimit(q.limit, 100) * 10);
      return new Envelope((r as { items: unknown[] }).items, { nextCursor: (r as { nextCursor: string | null }).nextCursor });
    }
    return this.attendance.route(who, parseId(id), true);
  }

  @Get('sessions/:id/timeline')
  timeline(@Auth() who: AdminPrincipal, @Param('id') id: string) {
    return this.attendance.timeline(who, parseId(id));
  }

  @Post('sessions/:id/force-close') @HttpCode(200)
  forceClose(@Auth() who: AdminPrincipal, @Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.attendance.forceClose(who, parseId(id), meta);
  }
}
