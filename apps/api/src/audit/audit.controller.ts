import { Controller, Get, Module, Query } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { DbService, Param } from '../db/db.service';
import { AdminOnly, Auth } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { decodeCursor, encodeCursor, pageLimit, pageNo, parseJson, sid } from '../common/ids';
import { iso, parseDateRange } from '../common/time';
import { paged } from '../common/http';

class AuditQuery {
  @IsOptional() @IsString() @MaxLength(60) action?: string;
  @IsOptional() @IsString() @MaxLength(40) entity?: string;
  @IsOptional() @IsString() @MaxLength(40) entityId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() limit?: string;
}

interface Row {
  id: number;
  actor_type: string;
  actor_id: number | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  user_agent: string | null;
  at: Date;
}

@AdminOnly()
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly db: DbService) {}

  @Get()
  async list(@Auth() who: AdminPrincipal, @Query() q: AuditQuery) {
    const limit = pageLimit(q.limit);
    const range = parseDateRange(q.from, q.to, 366, 30);
    const where = ['company_id = ?', 'at BETWEEN ? AND ?'];
    const params: Param[] = [who.companyId, range.from, range.to];
    if (q.action) (where.push('action = ?'), params.push(q.action));
    if (q.entity) (where.push('entity = ?'), params.push(q.entity));
    if (q.entityId) (where.push('entity_id = ?'), params.push(q.entityId));
    const page = pageNo(q.page);
    let total: number | undefined;
    if (page) total = Number((await this.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_logs WHERE ${where.join(' AND ')}`, params))?.n ?? 0);
    const cur = page ? null : decodeCursor(q.cursor);
    if (cur) (where.push('id < ?'), params.push(cur));
    const rows = await this.db.q<Row>(`SELECT * FROM audit_logs WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?${page ? ' OFFSET ?' : ''}`, page ? [...params, limit, (page - 1) * limit] : [...params, limit + 1]);
    return paged({
      total, page: page ?? undefined,
      items: rows.slice(0, limit).map((r) => ({
        id: String(r.id), actorType: r.actor_type, actorId: sid(r.actor_id), action: r.action, entity: r.entity, entityId: r.entity_id,
        before: parseJson(r.before, null), after: parseJson(r.after, null), ip: r.ip, userAgent: r.user_agent, at: iso(r.at),
      })),
      nextCursor: !page && rows.length > limit ? encodeCursor(rows[limit - 1].id) : null,
    });
  }
}

@Module({ controllers: [AuditController] })
export class AuditApiModule {}
