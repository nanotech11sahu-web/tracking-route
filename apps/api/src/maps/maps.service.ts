import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';
import { RedisService } from '../infra/redis.service';
import { geohash } from './geohash';

export interface GeocodingProvider {
  readonly name: string;
  reverse(lat: number, lng: number): Promise<string | null>;
}

export interface RoadsProvider {
  readonly name: string;
  snap(points: Array<{ lat: number; lng: number; t: number }>): Promise<Array<{ lat: number; lng: number }> | null>;
}

export interface TileConfig {
  provider: 'OSM' | 'GOOGLE';
  tileUrl?: string;
  attribution?: string;
  apiKey?: string | null;
  mapId?: string | null;
}

class RateGate {
  private last = 0;
  private chain: Promise<void> = Promise.resolve();
  constructor(private readonly minGapMs: number) {}
  wait(): Promise<void> {
    this.chain = this.chain.then(async () => {
      const gap = this.last + this.minGapMs - Date.now();
      if (gap > 0) await new Promise((r) => setTimeout(r, gap));
      this.last = Date.now();
    });
    return this.chain;
  }
}

export class NominatimGeocoder implements GeocodingProvider {
  readonly name = 'nominatim';
  private readonly gate = new RateGate(1100);
  constructor(private readonly baseUrl: string, private readonly userAgent: string) {}
  async reverse(lat: number, lng: number) {
    await this.gate.wait();
    const url = `${this.baseUrl.replace(/\/$/, '')}/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`;
    const r = await fetch(url, { headers: { 'User-Agent': this.userAgent, 'Accept-Language': 'en-IN,en' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('Nominatim HTTP ' + r.status);
    const j = (await r.json()) as { display_name?: string };
    return j.display_name ? j.display_name.slice(0, 255) : null;
  }
}

export class GoogleGeocoder implements GeocodingProvider {
  readonly name = 'google';
  constructor(private readonly key: string) {}
  async reverse(lat: number, lng: number) {
    const r = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${this.key}&language=en`, { signal: AbortSignal.timeout(8000) });
    const j = (await r.json()) as { status: string; results?: Array<{ formatted_address: string }> };
    if (j.status !== 'OK' && j.status !== 'ZERO_RESULTS') throw new Error('Google geocode ' + j.status);
    return j.results?.[0]?.formatted_address?.slice(0, 255) ?? null;
  }
}

export class NoopRoads implements RoadsProvider {
  readonly name = 'none';
  async snap() {
    return null;
  }
}

export class OsrmRoads implements RoadsProvider {
  readonly name = 'osrm';
  constructor(private readonly baseUrl: string) {}
  async snap(points: Array<{ lat: number; lng: number; t: number }>) {
    if (points.length < 2) return null;
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const ts = points.map((p) => Math.round(p.t / 1000)).join(';');
    const r = await fetch(`${this.baseUrl.replace(/\/$/, '')}/match/v1/driving/${coords}?timestamps=${ts}&geometries=geojson&overview=full`, { signal: AbortSignal.timeout(15000) });
    const j = (await r.json()) as { code: string; matchings?: Array<{ geometry: { coordinates: Array<[number, number]> } }> };
    if (j.code !== 'Ok' || !j.matchings?.length) return null;
    return j.matchings.flatMap((m) => m.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })));
  }
}

export class GoogleRoads implements RoadsProvider {
  readonly name = 'google';
  constructor(private readonly key: string) {}
  async snap(points: Array<{ lat: number; lng: number; t: number }>) {
    const out: Array<{ lat: number; lng: number }> = [];
    for (let i = 0; i < points.length; i += 100) {
      const path = points.slice(i, i + 100).map((p) => `${p.lat},${p.lng}`).join('|');
      const r = await fetch(`https://roads.googleapis.com/v1/snapToRoads?interpolate=true&path=${encodeURIComponent(path)}&key=${this.key}`, { signal: AbortSignal.timeout(15000) });
      const j = (await r.json()) as { snappedPoints?: Array<{ location: { latitude: number; longitude: number } }> };
      if (!j.snappedPoints) return null;
      out.push(...j.snappedPoints.map((s) => ({ lat: s.location.latitude, lng: s.location.longitude })));
    }
    return out;
  }
}

const CACHE_DAYS = 90;

@Injectable()
export class MapsService {
  private readonly log = new Logger('Maps');
  readonly geocoder: GeocodingProvider | null;
  readonly roads: RoadsProvider;

  constructor(private readonly db: DbService, private readonly redis: RedisService, @Inject(ENV) private readonly env: Env) {
    const google = env.MAPS_PROVIDER === 'GOOGLE' && env.GOOGLE_MAPS_SERVER_KEY;
    this.geocoder = env.GEOCODING === 'off' ? null : google ? new GoogleGeocoder(env.GOOGLE_MAPS_SERVER_KEY) : new NominatimGeocoder(env.NOMINATIM_URL, env.GEOCODER_USER_AGENT);
    this.roads = env.OSRM_URL ? new OsrmRoads(env.OSRM_URL) : google ? new GoogleRoads(env.GOOGLE_MAPS_SERVER_KEY) : new NoopRoads();
  }

  tileConfig(provider: 'OSM' | 'GOOGLE'): TileConfig {
    if (provider === 'GOOGLE') return { provider, apiKey: this.env.GOOGLE_MAPS_BROWSER_KEY || null, mapId: this.env.GOOGLE_MAPS_MAP_ID || null };
    return { provider: 'OSM', tileUrl: this.env.MAP_TILE_URL, attribution: this.env.MAP_TILE_ATTRIBUTION };
  }

  private async count(companyId: number, api: string) {
    const month = new Date().toISOString().slice(0, 7);
    await this.db.exec('INSERT INTO maps_usage (company_id, month, api, calls) VALUES (?,?,?,1) ON DUPLICATE KEY UPDATE calls = calls + 1', [companyId, month, api]).catch(() => undefined);
  }

  async usage(companyId: number) {
    const month = new Date().toISOString().slice(0, 7);
    const rows = await this.db.q<{ api: string; calls: number }>('SELECT api, calls FROM maps_usage WHERE company_id = ? AND month = ?', [companyId, month]);
    return { month, calls: Object.fromEntries(rows.map((r) => [r.api, Number(r.calls)])) };
  }

  async reverse(companyId: number, lat: number, lng: number): Promise<string | null> {
    if (!this.geocoder) return null;
    const gh = geohash(lat, lng, 8);
    const r = this.redis.available;
    if (r) {
      const hit = await r.get('geo:' + gh).catch(() => null);
      if (hit) return hit;
    }
    const row = await this.db.one<{ address: string; fetched_at: Date }>('SELECT address, fetched_at FROM geocode_cache WHERE geohash = ?', [gh]);
    if (row && Date.now() - new Date(row.fetched_at).getTime() < CACHE_DAYS * 86400000) return row.address;
    try {
      const address = await this.geocoder.reverse(lat, lng);
      await this.count(companyId, 'geocode:' + this.geocoder.name);
      if (!address) return null;
      await this.db.exec('INSERT INTO geocode_cache (geohash, address, provider, fetched_at) VALUES (?,?,?,NOW(3)) ON DUPLICATE KEY UPDATE address = VALUES(address), provider = VALUES(provider), fetched_at = NOW(3)', [gh, address, this.geocoder.name]);
      if (r) await r.set('geo:' + gh, address, 'EX', CACHE_DAYS * 86400).catch(() => undefined);
      return address;
    } catch (e) {
      this.log.warn('Reverse geocode failed: ' + (e as Error).message);
      return null;
    }
  }

  async snap(companyId: number, points: Array<{ lat: number; lng: number; t: number }>) {
    if (this.roads.name === 'none') return null;
    try {
      const out = await this.roads.snap(points);
      await this.count(companyId, 'roads:' + this.roads.name);
      return out;
    } catch (e) {
      this.log.warn('Road snapping failed: ' + (e as Error).message);
      return null;
    }
  }
}

@Global()
@Module({ providers: [MapsService], exports: [MapsService] })
export class MapsModule {}
