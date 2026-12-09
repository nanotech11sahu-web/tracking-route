import { Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { haversine, pointInPolygon } from '../common/geo';
import { parseJson } from '../common/ids';

interface Fence {
  type: string;
  shape_type: 'POLYGON' | 'CIRCLE';
  geometry: unknown;
}

@Injectable()
export class GeofenceService {
  constructor(private readonly db: DbService) {}

  async allowedCheck(companyId: number, lat: number, lng: number): Promise<{ configured: boolean; inside: boolean; restricted: boolean }> {
    const fences = await this.db.q<Fence>('SELECT type, shape_type, geometry FROM geofences WHERE company_id = ? AND active = 1 AND deleted_at IS NULL', [companyId]);
    const allowed = fences.filter((f) => f.type !== 'RESTRICTED');
    const restricted = fences.filter((f) => f.type === 'RESTRICTED').some((f) => this.contains(f, lat, lng));
    return { configured: allowed.length > 0, inside: allowed.some((f) => this.contains(f, lat, lng)), restricted };
  }

  contains(f: Fence, lat: number, lng: number): boolean {
    const g = parseJson<Record<string, unknown>>(f.geometry, {});
    if (f.shape_type === 'CIRCLE') {
      const c = g as { lat?: number; lng?: number; radiusM?: number };
      return typeof c.lat === 'number' && typeof c.lng === 'number' && typeof c.radiusM === 'number' && haversine(lat, lng, c.lat, c.lng) <= c.radiusM;
    }
    const coords = (g as { coordinates?: Array<Array<[number, number]>> }).coordinates;
    return Array.isArray(coords) && Array.isArray(coords[0]) && pointInPolygon(lat, lng, coords[0]);
  }
}
