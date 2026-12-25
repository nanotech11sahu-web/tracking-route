import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .enum(['true', 'false', '1', '0', ''])
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : v === 'true' || v === '1'));

const DEFAULT_JWT = 'dev-secret-change-me-dev-secret-change-me';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters').default(DEFAULT_JWT),
    JWT_EMPLOYEE_SECRET: z.string().min(32).optional(),
    DB_HOST: z.string().default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().default(3306),
    DB_USER: z.string().default(''),
    DB_PASSWORD: z.string().default(''),
    DB_NAME: z.string().default(''),
    DB_SSL: bool(false),
    DB_ALLOW_PUBLIC_KEY: bool(false),
    DB_POOL: z.coerce.number().int().min(1).max(50).default(5),
    RUN_MIGRATIONS: bool(true),
    REDIS_URL: z.string().default(''),
    QUEUE_MODE: z.enum(['inline', 'bullmq']).default('inline'),
    SCHEDULER: z.enum(['in-process', 'bullmq-repeatable', 'off']).default('in-process'),
    LIVE_TRANSPORT: z.enum(['socket', 'polling']).default('socket'),
    CLOUDINARY_URL: z.string().default(''),
    ADMIN_EMAIL: z.string().email().default('admin@fieldtrack.local'),
    ADMIN_PASSWORD: z.string().default('admin1234'),
    COMPANY_NAME: z.string().default('PMC SMART TRACK Demo Co'),
    SEED_DEMO: bool(false),
    TEST_KEY: z.string().default(''),
    /** The one platform super admin, created on first start when both are set and none exists yet. */
    PLATFORM_ADMIN_EMAIL: z.string().email().or(z.literal('')).default(''),
    PLATFORM_ADMIN_PASSWORD: z.string().default(''),
    SIGNUP_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(5),
    CRON_SECRET: z.string().default(''),
    CORS_ORIGIN: z.string().default(''),
    FIREBASE_SERVICE_ACCOUNT_B64: z.string().default(''),
    ENABLE_DOCS: bool(false),
    MAPS_PROVIDER: z.enum(['OSM', 'GOOGLE']).default('OSM'),
    GEOCODING: z.enum(['on', 'off']).default('on'),
    NOMINATIM_URL: z.string().url().default('https://nominatim.openstreetmap.org'),
    GEOCODER_USER_AGENT: z.string().default('PMCSmartTrack/1.0 (field-force tracking; admin contact via company website)'),
    OSRM_URL: z.string().default(''),
    GOOGLE_MAPS_SERVER_KEY: z.string().default(''),
    GOOGLE_MAPS_BROWSER_KEY: z.string().default(''),
    GOOGLE_MAPS_MAP_ID: z.string().default(''),
    MAP_TILE_URL: z.string().default('https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
    MAP_TILE_ATTRIBUTION: z.string().default('&copy; OpenStreetMap contributors'),
    SMTP_URL: z.string().default(''),
    MAIL_FROM: z.string().default('PMC SMART TRACK <no-reply@fieldtrack.local>'),
    LOGIN_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(5),
    BATCH_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(6),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV !== 'production') return;
    if (e.JWT_SECRET === DEFAULT_JWT) ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Set a real JWT_SECRET in production' });
    if (e.ADMIN_PASSWORD === 'admin1234') ctx.addIssue({ code: 'custom', path: ['ADMIN_PASSWORD'], message: 'Set a real ADMIN_PASSWORD in production' });
    if (e.SEED_DEMO) ctx.addIssue({ code: 'custom', path: ['SEED_DEMO'], message: 'SEED_DEMO is not allowed in production' });
  });

export type Env = z.infer<typeof envSchema>;

export function loadDotEnv() {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  for (const p of [path.join(process.cwd(), '.env'), path.join(__dirname, '..', '..', '..', '..', '.env')]) {
    if (fs.existsSync(p)) {
      process.loadEnvFile(p);
      return p;
    }
  }
  return null;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const r = envSchema.safeParse(source);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error('Invalid environment variables:\n' + lines);
  }
  return r.data;
}

export const ENV = Symbol('ENV');
