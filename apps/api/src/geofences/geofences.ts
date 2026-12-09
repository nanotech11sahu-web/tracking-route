import { Body, Controller, Delete, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsIn, IsObject, IsOptional, IsString, Length } from 'class-validator';
import { DbService, Param as P } from '../db/db.service';
import { AppError, notFound } from '../common/errors';
import { parseId, parseJson } from '../common/ids';
import { iso } from '../common/time';
import { AdminOnly, Auth, Dashboard, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';

class GeofenceDto {
  @IsString() @Length(2, 120) name: string;
  @IsIn(['OFFICE', 'ZONE', 'RESTRICTED']) type: 'OFFICE' | 'ZONE' | 'RESTRICTED';
  @IsIn(['POLYGON', 'CIRCLE']) shapeType: 'POLYGON' | 'CIRCLE';
  @IsObject() geometry: Record<string, unknown>;
  @IsOptional() @IsBoolean() active?: boolean;
}

class GeofencePatch {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsIn(['OFFICE', 'ZONE', 'RESTRICTED']) type?: 'OFFICE' | 'ZONE' | 'RESTRICTED';
  @IsOptional() @IsIn(['POLYGON', 'CIRCLE']) shapeType?: 'POLYGON' | 'CIRCLE';
  @IsOptional() @IsObject() geometry?: Record<string, unknown>;
  @IsOptional() @IsBoolean() active?: boolean;
}

const inLat = (v: unknown) => typeof v === 'number' && v >= -90 && v <= 90;
const inLng = (v: unknown) => typeof v === 'number' && v >= -180 && v <= 180;

export function validateGeometry(shape: 'POLYGON' | 'CIRCLE', g: Record<string, unknown>): Record<string, unknown> {
  const fail = (m: string) => new AppError('VALIDATION_FAILED', m, 400, [{ field: 'geometry', code: 'shape', message: m }]);
  if (shape === 'CIRCLE') {
    const { lat, lng, radiusM } = g as { lat?: unknown; lng?: unknown; radiusM?: unknown };
    if (!inLat(lat) || !inLng(lng)) throw fail('Circle needs lat and lng');
    if (typeof radiusM !== 'number' || radiusM < 25 || radiusM > 50000) throw fail('radiusM must be 25-50000');
    return { lat, lng, radiusM };
  }
  const coords = (g as { coordinates?: unknown }).coordinates;
  if (!Array.isArray(coords) || !Array.isArray(coords[0])) throw fail('Polygon needs GeoJSON coordinates [[[lng, lat], ...]]');
  const ring = coords[0] as unknown[];
  if (ring.length < 4 || ring.length > 500) throw fail('Polygon ring needs 4-500 points');
  for (const p of ring) if (!Array.isArray(p) || !inLng(p[0]) || !inLat(p[1])) throw fail('Each point is [lng, lat]');
  const first = ring[0] as number[];
  const last = ring[ring.length - 1] as number[];
  if (first[0] !== last[0] || first[1] !== last[1]) (ring as number[][]).push([first[0], first[1]]);
  return { type: 'Polygon', coordinates: [ring] };
}

interface Row {
  id: number;
  name: string;
  type: string;
  shape_type: 'POLYGON' | 'CIRCLE';
  geometry: unknown;
  active: number;
  created_at: Date;
  updated_at: Date;
}

@Injectable()
export class GeofencesService {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  view(r: Row) {
    return { id: String(r.id), name: r.name, type: r.type, shapeType: r.shape_type, geometry: parseJson(r.geometry, {}), active: !!r.active, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) };
  }

  async list(companyId: number) {
    return (await this.db.q<Row>('SELECT * FROM geofences WHERE company_id = ? AND deleted_at IS NULL ORDER BY name', [companyId])).map((r) => this.view(r));
  }

  private async get(companyId: number, id: number) {
    const r = await this.db.one<Row>('SELECT * FROM geofences WHERE id = ? AND company_id = ? AND deleted_at IS NULL', [id, companyId]);
    if (!r) throw notFound('Geofence');
    return r;
  }

  async create(who: AdminPrincipal, dto: GeofenceDto, meta: ReqMeta) {
    const geometry = validateGeometry(dto.shapeType, dto.geometry);
    const r = await this.db.exec('INSERT INTO geofences (company_id, name, type, shape_type, geometry, active) VALUES (?,?,?,?,?,?)', [who.companyId, dto.name, dto.type, dto.shapeType, JSON.stringify(geometry), dto.active === false ? 0 : 1]);
    const v = this.view(await this.get(who.companyId, r.insertId));
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'geofence.create', entity: 'geofence', entityId: r.insertId, after: v, ...meta });
    return v;
  }

  async update(who: AdminPrincipal, id: number, dto: GeofencePatch, meta: ReqMeta) {
    const cur = await this.get(who.companyId, id);
    const sets: string[] = [];
    const params: P[] = [];
    if (dto.name) (sets.push('name = ?'), params.push(dto.name));
    if (dto.type) (sets.push('type = ?'), params.push(dto.type));
    if (dto.active !== undefined) (sets.push('active = ?'), params.push(dto.active ? 1 : 0));
    if (dto.geometry || dto.shapeType) {
      const shape = dto.shapeType ?? cur.shape_type;
      sets.push('shape_type = ?', 'geometry = ?');
      params.push(shape, JSON.stringify(validateGeometry(shape, dto.geometry ?? parseJson(cur.geometry, {}))));
    }
    if (sets.length) await this.db.exec(`UPDATE geofences SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
    const after = this.view(await this.get(who.companyId, id));
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'geofence.update', entity: 'geofence', entityId: id, before: this.view(cur), after, ...meta });
    return after;
  }

  async remove(who: AdminPrincipal, id: number, meta: ReqMeta) {
    await this.get(who.companyId, id);
    await this.db.exec('UPDATE geofences SET deleted_at = NOW(3), active = 0 WHERE id = ?', [id]);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'geofence.delete', entity: 'geofence', entityId: id, ...meta });
    return { deleted: true };
  }
}

@Controller('admin/geofences')
export class GeofencesController {
  constructor(private readonly svc: GeofencesService) {}
  @Dashboard() @Get() list(@Auth() who: AdminPrincipal) {
    return this.svc.list(who.companyId);
  }
  @AdminOnly() @Post() create(@Auth() who: AdminPrincipal, @Body() dto: GeofenceDto, @Meta() meta: ReqMeta) {
    return this.svc.create(who, dto, meta);
  }
  @AdminOnly() @Patch(':id') update(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() dto: GeofencePatch, @Meta() meta: ReqMeta) {
    return this.svc.update(who, parseId(id), dto, meta);
  }
  @AdminOnly() @Delete(':id') remove(@Auth() who: AdminPrincipal, @Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.svc.remove(who, parseId(id), meta);
  }
}

@Module({ controllers: [GeofencesController], providers: [GeofencesService] })
export class GeofencesModule {}
