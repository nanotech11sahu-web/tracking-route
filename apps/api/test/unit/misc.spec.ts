import { DEFAULT_SETTINGS, passwordProblems, settingsSchema, shiftProblems } from '@fieldtrack/shared';
import { sanitizeImage } from '../../src/files/image';
import { totpAt, verifyTotp } from '../../src/auth/totp';
import { ScryptHasher } from '../../src/auth/password.hasher';
import { parseCsv } from '../../src/employees/employees.service';
import { riskOf } from '../../src/attendance/sessions.repository';
import { scopeClause } from '../../src/common/scope';
import { splitStatements } from '../../src/db/migrator';
import { initialPartitions, monthBound } from '../../src/db/partitions';
import { deriveStatus } from '../../src/live/live.controller';
import { emptyLive } from '../../src/live/live.service';
import { loadEnv } from '../../src/config/env';

describe('images', () => {
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x08]), Buffer.from('Exif\0\0')]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9])]);
  it('strips EXIF from JPEG', () => {
    const out = sanitizeImage(jpeg, 1000);
    expect(out.kind).toBe('jpeg');
    expect(out.data.includes(Buffer.from('Exif'))).toBe(false);
    expect(out.data.length).toBe(jpeg.length - app1.length);
  });
  it('rejects non-images by magic bytes and oversize files', () => {
    expect(() => sanitizeImage(Buffer.from('GIF89a....'), 1000)).toThrow('Only JPEG or PNG');
    expect(() => sanitizeImage(jpeg, 5)).toThrow('at most');
  });
});

describe('auth helpers', () => {
  it('hashes and verifies with scrypt', async () => {
    const h = new ScryptHasher();
    const s = await h.hash('secret123');
    expect(s.startsWith('scrypt$')).toBe(true);
    expect(await h.verify('secret123', s)).toBe(true);
    expect(await h.verify('wrong', s)).toBe(false);
  });
  it('verifies TOTP within one step', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const now = Date.now();
    expect(verifyTotp(secret, totpAt(secret, now - 30000), now)).toBe(true);
    expect(verifyTotp(secret, '000000', now)).toBe(totpAt(secret, now) === '000000');
  });
  it('enforces password rules', () => {
    expect(passwordProblems('short1')).toBeTruthy();
    expect(passwordProblems('onlyletters')).toBeTruthy();
    expect(passwordProblems('E001abc12', ['E001abc12'])).toBeTruthy();
    expect(passwordProblems('good pass 1')).toBeNull();
  });
});

describe('settings and validation', () => {
  it('defaults are valid and bounds enforced', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(settingsSchema.partial().safeParse({ trackingIntervalSec: 30 }).success).toBe(false);
    expect(settingsSchema.partial().safeParse({ trackingIntervalSec: 120 }).success).toBe(true);
  });
  it('shift end must follow start', () => {
    expect(shiftProblems('09:00', '08:00')).toBeTruthy();
    expect(shiftProblems('09:00', '18:00')).toBeNull();
    expect(shiftProblems('22:00', '06:00', true)).toBeNull();
  });
  it('env refuses default secrets in production', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow('JWT_SECRET');
    expect(() => loadEnv({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), ADMIN_PASSWORD: 'Strong-pass-1', SEED_DEMO: 'true' })).toThrow('SEED_DEMO');
    expect(loadEnv({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), ADMIN_PASSWORD: 'Strong-pass-1' }).PORT).toBe(3000);
  });
});

describe('misc', () => {
  it('parses CSV with quotes', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'he said "hi"']]);
  });
  it('scores risk', () => {
    expect(riskOf([], { gaps: 0, jumps: 0 }).level).toBe('LOW');
    expect(riskOf(['MOCK'], { gaps: 0, jumps: 0 }).level).toBe('HIGH');
    expect(riskOf(['OFFLINE_PUNCH'], { gaps: 2, jumps: 0 }).level).toBe('MEDIUM');
  });
  it('scopes managers to their team', () => {
    expect(scopeClause({ kind: 'USER', id: 7, companyId: 1, role: 'MANAGER', name: 'm' })).toEqual({ sql: 'e.manager_id = ?', params: [7] });
    expect(scopeClause({ kind: 'USER', id: 1, companyId: 1, role: 'ADMIN', name: 'a' }).sql).toBe('1=1');
  });
  it('splits migrations and builds partitions', () => {
    expect(splitStatements('CREATE TABLE a (x INT);\n-- c\nCREATE TABLE b (y INT);\n')).toHaveLength(2);
    expect(monthBound(1, new Date(Date.UTC(2026, 11, 15))).name).toBe('p202701');
    expect(initialPartitions(new Date(Date.UTC(2026, 11, 15)))).toContain('PARTITION pmax VALUES LESS THAN MAXVALUE');
  });
  it('derives live status', () => {
    const l = { ...emptyLive(1), status: 'ON_DUTY_STOPPED' as const, lastPointAt: new Date().toISOString() };
    expect(deriveStatus(l, 15, true)).toBe('ON_DUTY_STOPPED');
    expect(deriveStatus({ ...l, lastPointAt: new Date(Date.now() - 20 * 60000).toISOString() }, 15, true)).toBe('OFFLINE');
    expect(deriveStatus(l, 15, false)).toBe('OFF_DUTY');
    expect(deriveStatus({ ...l, speedMps: 5, lastMovingAt: new Date().toISOString() }, 15, true)).toBe('ON_DUTY_MOVING');
  });
});
