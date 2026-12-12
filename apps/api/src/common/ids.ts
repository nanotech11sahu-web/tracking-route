import { AppError } from './errors';

export const sid = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export function parseId(v: unknown, field = 'id'): number {
  const s = String(v ?? '');
  if (!/^\d{1,18}$/.test(s) || Number(s) < 1 || !Number.isSafeInteger(Number(s))) {
    throw new AppError('VALIDATION_FAILED', `${field} must be a numeric id string`, 400, [{ field, code: 'id', message: 'Invalid id' }]);
  }
  return Number(s);
}

export function encodeCursor(v: number | string): string {
  return Buffer.from(String(v)).toString('base64url');
}

export function decodeCursor(c?: string): number | null {
  if (!c) return null;
  const n = Number(Buffer.from(c, 'base64url').toString());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function pageLimit(v: unknown, def = 50): number {
  const n = Number(v ?? def);
  if (!Number.isInteger(n) || n < 1) return def;
  return Math.min(n, 100);
}

/** 1-based page number from ?page=, or null when the caller pages by cursor instead. */
export function pageNo(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : null;
}

export function parseJson<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v as T;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

/** Shop address with its city added when the address does not already mention it. */
export function fullAddress(address?: string | null, city?: string | null): string | null {
  const a = address?.trim();
  const c = city?.trim();
  if (!a) return c || null;
  return c && !a.toLowerCase().includes(c.toLowerCase()) ? `${a}, ${c}` : a;
}
