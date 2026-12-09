import type { LatLng } from './types';

const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const GLIDE_MS = 900;

export function glide(from: LatLng, to: LatLng, apply: (p: LatLng) => void): () => void {
  if (reduce || (from[0] === to[0] && from[1] === to[1])) {
    apply(to);
    return () => undefined;
  }
  const start = performance.now();
  let raf = 0;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / GLIDE_MS);
    const e = 1 - Math.pow(1 - t, 3);
    apply([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]);
    if (t < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
