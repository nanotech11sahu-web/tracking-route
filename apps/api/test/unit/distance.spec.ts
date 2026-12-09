import { POINT_FLAGS } from '@fieldtrack/shared';
import { computeDistance, TrackPoint } from '../../src/tracking/distance';
import { encodePolyline, haversine, simplify, pointInPolygon, boundingBox } from '../../src/common/geo';

const t0 = Date.UTC(2026, 11, 9, 4, 0, 0);
const pt = (i: number, lat: number, lng: number, extra: Partial<TrackPoint> = {}): TrackPoint => ({ id: i, lat, lng, accuracyM: 8, flags: 0, t: t0 + i * 60000, ...extra });
const north = (m: number) => m / 111320;

describe('distance algorithm', () => {
  it('does not grow while standing still (jitter filter)', () => {
    const pts = Array.from({ length: 60 }, (_, i) => pt(i, 28.6 + north((i % 2 ? 6 : -6)), 77.2, { accuracyM: 12 }));
    const r = computeDistance(pts);
    expect(r.distanceM).toBe(0);
    expect(r.stoppedTimeS).toBeGreaterThan(0);
  });

  it('measures a straight 1 km walk within 2%', () => {
    const pts = Array.from({ length: 11 }, (_, i) => pt(i, 28.6 + north(i * 100), 77.2));
    const r = computeDistance(pts);
    expect(r.distanceM).toBeGreaterThan(980);
    expect(r.distanceM).toBeLessThan(1020);
    expect(r.movingTimeS).toBe(600);
  });

  it('ignores mock, jump and low-accuracy points', () => {
    const pts = [
      pt(0, 28.6, 77.2),
      pt(1, 28.6 + north(100), 77.2),
      pt(2, 29.6, 77.2, { flags: POINT_FLAGS.MOCK }),
      pt(3, 30.6, 77.2, { flags: POINT_FLAGS.JUMP }),
      pt(4, 28.6 + north(5000), 77.2, { accuracyM: 80 }),
      pt(5, 28.6 + north(200), 77.2),
    ];
    const r = computeDistance(pts);
    expect(r.distanceM).toBeGreaterThan(190);
    expect(r.distanceM).toBeLessThan(210);
  });

  it('records a gap as estimated distance, not GPS distance', () => {
    const pts = [pt(0, 28.6, 77.2), pt(1, 28.6 + north(100), 77.2), { ...pt(2, 28.6 + north(5100), 77.2), t: t0 + 60000 + 20 * 60000 }];
    const r = computeDistance(pts);
    expect(r.gapCount).toBe(1);
    expect(r.estimatedM).toBeGreaterThan(4900);
    expect(r.distanceM).toBeLessThan(110);
    expect(r.segments.map((s) => s.kind)).toEqual(['TRACK', 'GAP', 'TRACK']);
  });

  it('uses the larger accuracy for the jitter threshold', () => {
    const pts = [pt(0, 28.6, 77.2, { accuracyM: 30 }), pt(1, 28.6 + north(40), 77.2, { accuracyM: 30 })];
    expect(computeDistance(pts).distanceM).toBe(0);
    const ok = [pt(0, 28.6, 77.2, { accuracyM: 30 }), pt(1, 28.6 + north(50), 77.2, { accuracyM: 30 })];
    expect(computeDistance(ok).distanceM).toBeGreaterThan(45);
  });
});

describe('geo helpers', () => {
  it('haversine of 1 degree latitude is ~111 km', () => {
    expect(Math.round(haversine(0, 0, 1, 0) / 1000)).toBe(111);
  });
  it('encodes Google polylines', () => {
    expect(encodePolyline([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }])).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  });
  it('simplifies a straight line to its endpoints', () => {
    const line = Array.from({ length: 20 }, (_, i) => ({ lat: 28.6 + north(i * 10), lng: 77.2 }));
    expect(simplify(line, 5)).toHaveLength(2);
  });
  it('point in polygon and bounding box', () => {
    const ring: Array<[number, number]> = [[77.2, 28.6], [77.3, 28.6], [77.3, 28.7], [77.2, 28.7], [77.2, 28.6]];
    expect(pointInPolygon(28.65, 77.25, ring)).toBe(true);
    expect(pointInPolygon(28.75, 77.25, ring)).toBe(false);
    const b = boundingBox(28.6, 77.2, 1000);
    expect(haversine(28.6, 77.2, b.maxLat, 77.2)).toBeCloseTo(1000, -1);
  });
});
