import { POINT_FLAGS } from '@fieldtrack/shared';
import { haversine } from '../common/geo';

export interface TrackPoint {
  id: number;
  lat: number;
  lng: number;
  accuracyM: number | null;
  flags: number;
  t: number;
}

export interface Segment {
  kind: 'TRACK' | 'GAP';
  points: TrackPoint[];
  distanceM: number;
}

export interface DistanceResult {
  distanceM: number;
  estimatedM: number;
  gapCount: number;
  movingTimeS: number;
  stoppedTimeS: number;
  countedIds: number[];
  segments: Segment[];
  gaps: Array<{ from: TrackPoint; to: TrackPoint; distanceM: number; durationS: number }>;
}

export const DISTANCE_RULES = { maxAccuracyM: 30, minStepM: 15, accuracyFactor: 1.5, gapSeconds: 600, gapMeters: 1000, movingSpeedMps: 0.5 };

export function isGood(p: TrackPoint): boolean {
  if (p.flags & (POINT_FLAGS.MOCK | POINT_FLAGS.JUMP)) return false;
  return p.accuracyM === null || p.accuracyM <= DISTANCE_RULES.maxAccuracyM;
}

export function computeDistance(all: TrackPoint[]): DistanceResult {
  const pts = all.filter(isGood).sort((a, b) => a.t - b.t || a.id - b.id);
  const res: DistanceResult = { distanceM: 0, estimatedM: 0, gapCount: 0, movingTimeS: 0, stoppedTimeS: 0, countedIds: [], segments: [], gaps: [] };
  if (!pts.length) return res;
  let last = pts[0];
  res.countedIds.push(last.id);
  let seg: Segment = { kind: 'TRACK', points: [last], distanceM: 0 };
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    const d = haversine(last.lat, last.lng, p.lat, p.lng);
    const dt = (p.t - last.t) / 1000;
    const threshold = Math.max(DISTANCE_RULES.minStepM, DISTANCE_RULES.accuracyFactor * Math.max(p.accuracyM ?? 0, last.accuracyM ?? 0));
    if (dt > DISTANCE_RULES.gapSeconds && d > DISTANCE_RULES.gapMeters) {
      res.gapCount++;
      res.estimatedM += d;
      res.gaps.push({ from: last, to: p, distanceM: d, durationS: dt });
      if (seg.points.length) res.segments.push(seg);
      res.segments.push({ kind: 'GAP', points: [last, p], distanceM: d });
      seg = { kind: 'TRACK', points: [p], distanceM: 0 };
      res.countedIds.push(p.id);
      last = p;
      continue;
    }
    if (d < threshold) {
      if (dt <= DISTANCE_RULES.gapSeconds) res.stoppedTimeS += Math.max(0, (p.t - pts[i - 1].t) / 1000);
      continue;
    }
    res.distanceM += d;
    seg.distanceM += d;
    seg.points.push(p);
    res.countedIds.push(p.id);
    if (dt > 0 && dt <= DISTANCE_RULES.gapSeconds) {
      if (d / dt >= DISTANCE_RULES.movingSpeedMps) res.movingTimeS += dt;
      else res.stoppedTimeS += dt;
    }
    last = p;
  }
  if (seg.points.length) res.segments.push(seg);
  res.distanceM = Math.round(res.distanceM);
  res.estimatedM = Math.round(res.estimatedM);
  res.movingTimeS = Math.round(res.movingTimeS);
  res.stoppedTimeS = Math.round(res.stoppedTimeS);
  return res;
}
