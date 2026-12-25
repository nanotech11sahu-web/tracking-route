import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Auth, Dashboard } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AppError } from '../common/errors';
import { scopeClause } from '../common/scope';
import { DbService } from '../db/db.service';
import { NotificationsService } from './notifications.service';

export class SendNoticeDto {
  @IsString() @Length(1, 60) title: string;
  @IsString() @Length(1, 240) message: string;
  /** Employee ids. Leave out to send to every active employee you can see. */
  @IsOptional() @IsArray() @ArrayMaxSize(500) @Matches(/^\d+$/, { each: true }) employeeIds?: string[];
}

@Controller('admin/notifications')
export class NotificationsController {
  constructor(private readonly db: DbService, private readonly push: NotificationsService) {}

  /** A visible notification on the employees' phones, for example a reminder or an announcement. */
  @Dashboard() @Post('notice') @HttpCode(200)
  async notice(@Auth() who: AdminPrincipal, @Body() dto: SendNoticeDto) {
    if (!this.push.enabled) throw new AppError('VALIDATION_FAILED', 'Push messages are not set up on this server yet');
    const scope = scopeClause(who, 'e');
    const ids = (dto.employeeIds ?? []).map(Number);
    const rows = await this.db.q<{ id: number }>(
      `SELECT e.id FROM employees e WHERE e.company_id = ? AND e.deleted_at IS NULL AND e.status = 'ACTIVE' AND ${scope.sql}${ids.length ? ` AND e.id IN (${ids.map(() => '?').join(',')})` : ''}`,
      [who.companyId, ...scope.params, ...ids],
    );
    let sent = 0;
    for (const r of rows) if ((await this.push.toEmployee(r.id, 'NOTICE', { title: dto.title.trim(), body: dto.message.trim() })).sent) sent++;
    return { sent, targeted: rows.length };
  }
}
