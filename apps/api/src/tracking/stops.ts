import { haversine } from '../common/geo';
import { isGood, TrackPoint } from './distance';

export interface DetectedStop {
  lat: number;
  lng: number;
  arrivedAt: number;
  departedAt: number;
  durationS: number;
  pointCount: number;
}

export function detectStops(all: TrackPoint[], radiusM: number, minMinutes: number, openEnded = false): DetectedStop[] {
  const pts = all.filter(isGood).sort((a, b) => a.t - b.t);
  const out: DetectedStop[] = [];
  let i = 0;
  while (i < pts.length) {
    let sumLat = pts[i].lat;
    let sumLng = pts[i].lng;
    let n = 1;
    let j = i + 1;
    while (j < pts.length) {
      const cLat = sumLat / n;
      const cLng = sumLng / n;
      if (haversine(cLat, cLng, pts[j].lat, pts[j].lng) > radiusM) break;
      sumLat += pts[j].lat;
      sumLng += pts[j].lng;
      n++;
      j++;
    }
    const last = pts[j - 1];
    const dur = (last.t - pts[i].t) / 1000;
    const stillThere = openEnded && j === pts.length;
    if (dur >= minMinutes * 60) {
      out.push({ lat: sumLat / n, lng: sumLng / n, arrivedAt: pts[i].t, departedAt: stillThere ? 0 : last.t, durationS: Math.round(dur), pointCount: n });
      i = j;
    } else i++;
  }
  return out;
}
