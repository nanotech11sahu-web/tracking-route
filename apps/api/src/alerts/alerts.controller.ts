import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ALERT_SEVERITIES, ALERT_STATUSES, ALERT_TYPES, AlertStatus, stripHtml } from '@fieldtrack/shared';
import { Auth, Dashboard } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { pageLimit, parseId } from '../common/ids';
import { paged } from '../common/http';
import { AlertsService } from './alerts.service';

class AlertQuery {
  @IsOptional() @IsIn(ALERT_STATUSES) status?: AlertStatus;
  @IsOptional() @IsIn(ALERT_TYPES) type?: string;
  @IsOptional() @IsIn(ALERT_SEVERITIES) severity?: string;
  @IsOptional() @IsString() employeeId?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() limit?: string;
}

class AlertPatch {
  @IsIn(['ACKNOWLEDGED', 'RESOLVED']) status: 'ACKNOWLEDGED' | 'RESOLVED';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@Dashboard()
@Controller('admin/alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  async list(@Auth() who: AdminPrincipal, @Query() q: AlertQuery) {
    return paged(await this.alerts.list(who, { ...q, employeeId: q.employeeId ? parseId(q.employeeId, 'employeeId') : undefined, limit: pageLimit(q.limit) }));
  }

  @Patch(':id')
  update(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() b: AlertPatch) {
    return this.alerts.update(who, parseId(id), b.status, b.note ? stripHtml(b.note) : undefined);
  }
}
