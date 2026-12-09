import { AppError } from './errors';

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

export function istDayStart(d = new Date()): Date {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

export function istDate(d = new Date()): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istMinutesOfDay(d = new Date()): number {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function istWeekday(d = new Date()): number {
  const w = new Date(d.getTime() + IST_OFFSET_MS).getUTCDay();
  return w === 0 ? 7 : w;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function parseInstant(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v : null;
  const n = typeof v === 'number' ? v : /^\d{10,16}$/.test(String(v)) ? Number(v) : NaN;
  const d = Number.isFinite(n) ? new Date(n) : new Date(String(v));
  return Number.isFinite(d.getTime()) ? d : null;
}

export function parseDateRange(from: string | undefined, to: string | undefined, maxDays: number, defaultDays = 7): { from: Date; to: Date } {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  for (const [field, v] of [['from', from], ['to', to]] as const) {
    if (v !== undefined && v !== '' && !day.test(v)) throw new AppError('VALIDATION_FAILED', `${field} must be yyyy-MM-dd`, 400, [{ field, code: 'date', message: 'Use yyyy-MM-dd' }]);
  }
  const end = to ? new Date(to + 'T23:59:59.999+05:30') : new Date(istDayStart().getTime() + 86400000 - 1);
  const start = from ? new Date(from + 'T00:00:00.000+05:30') : new Date(istDayStart(end).getTime() - (defaultDays - 1) * 86400000);
  if (end < start) throw new AppError('VALIDATION_FAILED', 'to must be on or after from', 400, [{ field: 'to', code: 'range', message: 'to must be on or after from' }]);
  if (end.getTime() - start.getTime() > maxDays * 86400000) {
    throw new AppError('VALIDATION_FAILED', `Date range may be at most ${maxDays} days`, 400, [{ field: 'from', code: 'range', message: `At most ${maxDays} days` }]);
  }
  return { from: start, to: end };
}

export const iso = (d: Date | string | null | undefined): string | null => (d ? new Date(d).toISOString() : null);
