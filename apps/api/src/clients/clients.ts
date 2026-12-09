import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, Patch, Post, Query, UseInterceptors } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { LIMITS, PATTERNS } from '@fieldtrack/shared';
import { DbService, Param as P } from '../db/db.service';
import { notFound } from '../common/errors';
import { decodeCursor, encodeCursor, pageLimit, parseId, sid } from '../common/ids';
import { iso } from '../common/time';
import { paged } from '../common/http';
import { AdminOnly, Auth, Dashboard, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { IdempotencyInterceptor } from '../infra/idempotency.service';

export class CreateClientDto {
  @IsString() @Length(2, 120) name: string;
  @IsOptional() @Matches(PATTERNS.phone, { message: 'phone must be a 10-digit Indian mobile number' }) phone?: string;
  @IsOptional() @IsString() @MaxLength(40) type?: string;
  @IsOptional() @IsString() @MaxLength(255) address?: string;
  @IsNumber({ maxDecimalPlaces: 7 }) @Min(-90) @Max(90) lat: number;
  @IsNumber({ maxDecimalPlaces: 7 }) @Min(-180) @Max(180) lng: number;
  @IsOptional() @IsInt() @Min(LIMITS.clientRadius.min) @Max(LIMITS.clientRadius.max) radiusM?: number;
}

class UpdateClientDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @Matches(PATTERNS.phone) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(40) type?: string | null;
  @IsOptional() @IsString() @MaxLength(255) address?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 7 }) @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 7 }) @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsInt() @Min(LIMITS.clientRadius.min) @Max(LIMITS.clientRadius.max) radiusM?: number;
  @IsOptional() @IsBoolean() verified?: boolean;
}

class ClientQuery {
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @IsOptional() @IsIn(['true', 'false']) verified?: string;
  @IsOptional() @Type(() => Number) @IsNumber() minLat?: number;
  @IsOptional() @Type(() => Number) @IsNumber() maxLat?: number;
  @IsOptional() @Type(() => Number) @IsNumber() minLng?: number;
  @IsOptional() @Type(() => Number) @IsNumber() maxLng?: number;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @IsString() limit?: string;
}

export interface ClientRow {
  id: number;
  name: string;
  phone: string | null;
  type: string | null;
  address: string | null;
  lat: number;
  lng: number;
  radius_m: number;
  verified: number;
  created_by_employee_id: number | null;
  created_by_name?: string | null;
  visit_count?: number;
  last_visit_at?: Date | null;
  created_at: Date;
}

@Injectable()
export class ClientsService {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  view(c: ClientRow) {
    return {
      id: String(c.id), name: c.name, phone: c.phone, type: c.type, address: c.address, lat: c.lat, lng: c.lng, radiusM: c.radius_m, verified: !!c.verified,
      createdByEmployeeId: sid(c.created_by_employee_id), createdByName: c.created_by_name ?? null, visitCount: Number(c.visit_count ?? 0), lastVisitAt: iso(c.last_visit_at ?? null), createdAt: iso(c.created_at),
    };
  }

  async list(who: AdminPrincipal, q: ClientQuery) {
    const limit = pageLimit(q.limit, 100);
    const where = ['c.company_id = ?', 'c.deleted_at IS NULL'];
    const params: P[] = [who.companyId];
    if (q.search) {
      const like = '%' + q.search.replace(/[%_\\]/g, '\\$&') + '%';
      where.push('(c.name LIKE ? OR c.address LIKE ? OR c.phone LIKE ?)');
      params.push(like, like, like);
    }
    if (q.verified) where.push(q.verified === 'true' ? 'c.verified = 1' : 'c.verified = 0');
    if (q.minLat !== undefined && q.maxLat !== undefined && q.minLng !== undefined && q.maxLng !== undefined) {
      where.push('c.lat BETWEEN ? AND ? AND c.lng BETWEEN ? AND ?');
      params.push(q.minLat, q.maxLat, q.minLng, q.maxLng);
    }
    const cur = decodeCursor(q.cursor);
    if (cur) (where.push('c.id < ?'), params.push(cur));
    const rows = await this.db.q<ClientRow>(
      `SELECT c.*, e.name AS created_by_name, (SELECT COUNT(*) FROM visits v WHERE v.client_id = c.id) AS visit_count, (SELECT MAX(check_in_at) FROM visits v WHERE v.client_id = c.id) AS last_visit_at
       FROM clients c LEFT JOIN employees e ON e.id = c.created_by_employee_id WHERE ${where.join(' AND ')} ORDER BY c.id DESC LIMIT ?`,
      [...params, limit + 1],
    );
    return { items: rows.slice(0, limit).map((r) => this.view(r)), nextCursor: rows.length > limit ? encodeCursor(rows[limit - 1].id) : null };
  }

  async get(companyId: number, id: number) {
    const r = await this.db.one<ClientRow>('SELECT * FROM clients WHERE id = ? AND company_id = ? AND deleted_at IS NULL', [id, companyId]);
    if (!r) throw notFound('Client');
    return r;
  }

  async create(who: AdminPrincipal, dto: CreateClientDto, meta: ReqMeta) {
    const r = await this.db.exec('INSERT INTO clients (company_id, name, phone, type, address, lat, lng, radius_m, verified) VALUES (?,?,?,?,?,?,?,?,1)', [
      who.companyId, dto.name.trim(), dto.phone ?? null, dto.type ?? null, dto.address ?? null, dto.lat, dto.lng, dto.radiusM ?? 100,
    ]);
    const c = this.view(await this.get(who.companyId, r.insertId));
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'client.create', entity: 'client', entityId: r.insertId, after: c, ...meta });
    return c;
  }

  async update(who: AdminPrincipal, id: number, dto: UpdateClientDto, meta: ReqMeta) {
    const before = this.view(await this.get(who.companyId, id));
    const map: Record<string, string> = { name: 'name', phone: 'phone', type: 'type', address: 'address', lat: 'lat', lng: 'lng', radiusM: 'radius_m', verified: 'verified' };
    const sets: string[] = [];
    const params: P[] = [];
    for (const [k, col] of Object.entries(map)) {
      const v = (dto as Record<string, unknown>)[k];
      if (v === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(typeof v === 'boolean' ? (v ? 1 : 0) : (v as P));
    }
    if (sets.length) await this.db.exec(`UPDATE clients SET ${sets.join(', ')} WHERE id = ? AND company_id = ?`, [...params, id, who.companyId]);
    const after = this.view(await this.get(who.companyId, id));
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'client.update', entity: 'client', entityId: id, before, after, ...meta });
    return after;
  }

  async remove(who: AdminPrincipal, id: number, meta: ReqMeta) {
    await this.get(who.companyId, id);
    await this.db.exec('UPDATE clients SET deleted_at = NOW(3) WHERE id = ?', [id]);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'client.delete', entity: 'client', entityId: id, ...meta });
    return { deleted: true };
  }
}

@Controller('admin/clients')
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Dashboard() @Get()
  async list(@Auth() who: AdminPrincipal, @Query() q: ClientQuery) {
    return paged(await this.clients.list(who, q));
  }

  @Dashboard() @Post() @UseInterceptors(IdempotencyInterceptor)
  create(@Auth() who: AdminPrincipal, @Body() dto: CreateClientDto, @Meta() meta: ReqMeta) {
    return this.clients.create(who, dto, meta);
  }

  @Dashboard() @Patch(':id')
  update(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() dto: UpdateClientDto, @Meta() meta: ReqMeta) {
    return this.clients.update(who, parseId(id), dto, meta);
  }

  @AdminOnly() @Delete(':id')
  remove(@Auth() who: AdminPrincipal, @Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.clients.remove(who, parseId(id), meta);
  }

  @Dashboard() @Post(':id/verify') @HttpCode(200)
  verify(@Auth() who: AdminPrincipal, @Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.clients.update(who, parseId(id), { verified: true }, meta);
  }
}

@Module({ controllers: [ClientsController], providers: [ClientsService], exports: [ClientsService] })
export class ClientsModule {}
