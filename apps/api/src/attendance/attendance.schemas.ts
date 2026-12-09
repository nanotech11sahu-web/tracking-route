import { z } from 'zod';
import { AppError } from '../common/errors';

const boolText = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((v) => v === true || v === 'true' || v === '1');
const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
const jsonText = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .union([z.string(), z.record(z.unknown())])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === '') return undefined;
      try {
        return typeof v === 'string' ? JSON.parse(v) : v;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Must be JSON' });
        return z.NEVER;
      }
    })
    .pipe(schema.optional());

export const deviceStateSchema = z
  .object({
    manufacturer: z.string().max(60).optional(),
    model: z.string().max(80).optional(),
    androidVersion: z.string().max(30).optional(),
    appVersion: z.string().max(30).optional(),
    appBuild: z.number().int().min(0).optional(),
    isRooted: z.boolean().optional(),
    isEmulator: z.boolean().optional(),
    devOptionsEnabled: z.boolean().optional(),
    adbEnabled: z.boolean().optional(),
    autoTimeEnabled: z.boolean().optional(),
    mockAppDetected: z.array(z.string().max(200)).max(50).optional(),
    locationEnabled: z.boolean().optional(),
    backgroundLocationGranted: z.boolean().optional(),
    preciseLocationGranted: z.boolean().optional(),
    notificationsGranted: z.boolean().optional(),
    batteryOptimizationIgnored: z.boolean().optional(),
    batteryPct: z.number().min(0).max(100).optional(),
    isCharging: z.boolean().optional(),
    networkType: z.string().max(12).optional(),
    signatureMismatch: z.boolean().optional(),
  })
  .strict();

export const punchInSchema = z
  .object({
    clientSessionId: z.string().min(8).max(64),
    lat: num(-90, 90),
    lng: num(-180, 180),
    accuracyM: num(0, 5000).optional(),
    recordedAt: z.coerce.number().int().positive(),
    elapsedRealtimeNanos: z.coerce.number().min(0).optional(),
    isMock: boolText,
    faceCheck: jsonText(z.object({ faces: z.number().int().min(0).max(20).optional(), blinkPassed: z.boolean().optional() }).strict()),
    deviceState: jsonText(deviceStateSchema),
    offline: boolText,
  })
  .strict();
export type PunchInInput = z.infer<typeof punchInSchema>;

export const punchOutSchema = z
  .object({
    sessionId: z.string().regex(/^\d{1,18}$/),
    lat: num(-90, 90).optional(),
    lng: num(-180, 180).optional(),
    accuracyM: num(0, 5000).optional(),
    recordedAt: z.coerce.number().int().positive().optional(),
    elapsedRealtimeNanos: z.coerce.number().min(0).optional(),
    reason: z.enum(['MANUAL', 'AUTO_SHIFT_END']).default('MANUAL'),
    deviceState: jsonText(deviceStateSchema),
    offline: boolText,
  })
  .strict();
export type PunchOutInput = z.infer<typeof punchOutSchema>;

export function parseForm<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  const details = r.error.issues.map((i) => ({ field: i.path.join('.') || 'body', code: i.code === 'unrecognized_keys' ? 'unknown_field' : i.code, message: i.message }));
  throw new AppError('VALIDATION_FAILED', details.map((d) => `${d.field}: ${d.message}`).join('; '), 400, details);
}
