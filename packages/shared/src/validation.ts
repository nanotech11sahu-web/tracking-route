import { z } from 'zod';

export const PATTERNS = {
  employeeCode: /^[A-Z0-9-]{3,20}$/,
  name: /^[\p{L} .'-]{2,80}$/u,
  phone: /^[6-9]\d{9}$/,
  hhmm: /^([01]\d|2[0-3]):[0-5]\d$/,
  pincode: /^[1-9]\d{5}$/,
};

export const LIMITS = {
  maxBatchPoints: 500,
  maxBatchEvents: 500,
  maxNoteLength: 500,
  maxDetailRangeDays: 31,
  maxReportRangeDays: 366,
  maxSelfieBytes: 500 * 1024,
  maxUploadBytes: 2 * 1024 * 1024,
  maxPageSize: 100,
  maxImportRows: 10000,
  maxImportBytes: 5 * 1024 * 1024,
  maxFollowUpDays: 365,
  clientRadius: { min: 25, max: 1000 },
};

export const employeeCodeSchema = z.string().trim().toUpperCase().regex(PATTERNS.employeeCode, 'Use 3-20 capital letters, digits or -');
export const nameSchema = z.string().trim().regex(PATTERNS.name, 'Use 2-80 letters, spaces, . \' -');
export const phoneSchema = z.string().trim().regex(PATTERNS.phone, 'Enter a 10-digit Indian mobile number');
export const emailSchema = z.string().trim().toLowerCase().email();
export const passwordSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one digit');
export const hhmmSchema = z.string().regex(PATTERNS.hhmm, 'Use HH:mm');

export function passwordProblems(password: string, avoid: string[] = []): string | null {
  const r = passwordSchema.safeParse(password);
  if (!r.success) return r.error.issues[0].message;
  if (avoid.some((a) => a && a.toLowerCase() === password.toLowerCase())) return 'Password must not equal the employee code or phone';
  return null;
}

export function shiftProblems(start: string, end: string, overnight = false): string | null {
  if (!PATTERNS.hhmm.test(start) || !PATTERNS.hhmm.test(end)) return 'Use HH:mm';
  if (!overnight && end <= start) return 'Shift end must be after shift start';
  return null;
}

export function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, '').trim();
}
