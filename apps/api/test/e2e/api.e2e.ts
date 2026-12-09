import WebSocket from 'ws';
import { POINT_FLAGS } from '@fieldtrack/shared';
import { DbService } from '../../src/db/db.service';
import { FileService, FileStore } from '../../src/files/file.service';
import { RulesService } from '../../src/tracking/rules.service';
import { JobRunner } from '../../src/jobs/job-runner';
import { NotificationsService } from '../../src/notifications/notifications.service';
import { boot, Ctx, resetDatabase, sleep } from './helpers';

const API = '/api/v1';
let ctx: Ctx;
let db: DbService;
const pushes: Array<{ token: string; data: Record<string, string> }> = [];
const stored = new Map<string, Buffer>();

class MemoryStore implements FileStore {
  configured = true;
  async upload(data: Buffer, folder: string) {
    const id = `${folder}/${stored.size + 1}`;
    stored.set(id, data);
    return { publicId: id, bytes: data.length };
  }
  signedUrl(id: string) {
    return `https://files.test/${id}?sig=x`;
  }
  async delete(id: string) {
    stored.delete(id);
  }
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08]), Buffer.from('Exif\0\0'), Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9])]);
const north = (m: number) => m / 111320;
const r7 = (v: number) => Math.round(v * 1e7) / 1e7;

async function empLogin(code: string, deviceId: string, password = 'test1234') {
  const r = await ctx.http.post(API + '/auth/employee/login').send({ employeeCode: code, password, device: { deviceId, model: 'Pixel 8', manufacturer: 'Google', fcmToken: 'fcm-' + deviceId } });
  return r;
}

function emp(token: string, deviceId: string) {
  const h = { Authorization: 'Bearer ' + token, 'X-Device-Id': deviceId };
  return {
    get: (p: string) => ctx.http.get(API + p).set(h),
    post: (p: string) => ctx.http.post(API + p).set(h),
    patch: (p: string) => ctx.http.patch(API + p).set(h),
  };
}

async function adminToken(email = 'admin@test.local', password = 'admin-pass-1') {
  const r = await ctx.http.post(API + '/auth/admin/login').send({ email, password });
  return r.body.data.accessToken as string;
}
const adm = (t: string) => ({
  get: (p: string) => ctx.http.get(API + p).set('Authorization', 'Bearer ' + t),
  post: (p: string) => ctx.http.post(API + p).set('Authorization', 'Bearer ' + t),
  patch: (p: string) => ctx.http.patch(API + p).set('Authorization', 'Bearer ' + t),
  put: (p: string) => ctx.http.put(API + p).set('Authorization', 'Bearer ' + t),
  del: (p: string) => ctx.http.delete(API + p).set('Authorization', 'Bearer ' + t),
});

function punchIn(e: ReturnType<typeof emp>, clientSessionId: string, extra: Record<string, string> = {}) {
  let req = e.post('/mobile/attendance/punch-in').field('clientSessionId', clientSessionId).field('lat', '28.6315').field('lng', '77.2167').field('accuracyM', '8').field('recordedAt', String(Date.now()));
  for (const [k, v] of Object.entries(extra)) req = req.field(k, v);
  return req;
}

let empToken = '';
let refreshToken = '';
let E1: ReturnType<typeof emp>;
let sessionId = '';
let admin = '';
let manager = '';

beforeAll(async () => {
  await resetDatabase();
  ctx = await boot();
  db = ctx.app.get(DbService);
  ctx.app.get(FileService).useStore(new MemoryStore());
  ctx.app.get(NotificationsService).setSender({ send: async (token, data) => void pushes.push({ token, data }) });
  admin = await adminToken();
  manager = await adminToken('manager@fieldtrack.local', 'test1234');
});

afterAll(async () => {
  await ctx.close();
});

describe('health and diagnostics', () => {
  it('1. live and ready are public', async () => {
    expect((await ctx.http.get(API + '/health/live')).body.data.status).toBe('ok');
    const r = await ctx.http.get(API + '/health/ready');
    expect(r.status).toBe(200);
    expect(r.body.data.details.database.status).toBe('up');
  });
  it('2. diagnostics need the test key; schema has partitions', async () => {
    expect((await ctx.http.get(API + '/diag/db')).body.error.code).toBe('UNAUTHENTICATED');
    const r = await ctx.http.get(API + '/diag/db?key=diag-key');
    expect(r.body.data.ok).toBe(true);
    expect(r.body.data.partitions.location_points).toContain('pmax');
    expect(r.body.data.migrations).toContain('001_init');
  });
  it('3. cron tick requires the secret', async () => {
    expect((await ctx.http.post(API + '/internal/cron/tick')).status).toBe(403);
    expect((await ctx.http.post(API + '/internal/cron/tick').set('X-Cron-Secret', 'cron-secret')).status).toBe(200);
  });
});

describe('employee auth and device binding', () => {
  it('4. validates the login body and returns every error', async () => {
    const r = await ctx.http.post(API + '/auth/employee/login').send({ employeeCode: 'x', extra: 1 });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
    expect(r.body.error.details.length).toBeGreaterThanOrEqual(3);
  });
  it('5. wrong password is rejected', async () => {
    expect((await empLogin('E001', 'phone-a', 'nope12345')).body.error.code).toBe('INVALID_CREDENTIALS');
  });
  it('6. first login binds the phone and returns tokens and config', async () => {
    const r = await empLogin('E001', 'phone-a');
    expect(r.status).toBe(200);
    expect(r.body.data.employee.id).toMatch(/^\d+$/);
    expect(r.body.data.config.trackingIntervalSec).toBe(60);
    empToken = r.body.data.accessToken;
    refreshToken = r.body.data.refreshToken;
    E1 = emp(empToken, 'phone-a');
  });
  it('7. another phone gets DEVICE_NOT_BOUND and raises an alert', async () => {
    expect((await empLogin('E001', 'phone-b')).body.error.code).toBe('DEVICE_NOT_BOUND');
    const a = await adm(admin).get('/admin/alerts?type=DEVICE_CHANGE_ATTEMPT');
    expect(a.body.data.length).toBe(1);
  });
  it('8. requests without the bound X-Device-Id are refused', async () => {
    const r = await ctx.http.get(API + '/mobile/me').set('Authorization', 'Bearer ' + empToken);
    expect(r.body.error.code).toBe('DEVICE_NOT_BOUND');
    expect((await E1.get('/mobile/me')).body.data.employeeCode).toBe('E001');
  });
  it('9. five failures lock the account', async () => {
    for (let i = 0; i < 5; i++) await empLogin('E005', 'phone-e5', 'wrong-pass-1');
    expect((await empLogin('E005', 'phone-e5')).body.error.code).toBe('ACCOUNT_LOCKED');
  });
  it('10. refresh rotates; reusing the old token revokes the family', async () => {
    const r1 = await ctx.http.post(API + '/auth/refresh').send({ refreshToken, deviceId: 'phone-a' });
    expect(r1.status).toBe(200);
    const newer = r1.body.data.refreshToken;
    expect(newer).not.toBe(refreshToken);
    const reuse = await ctx.http.post(API + '/auth/refresh').send({ refreshToken, deviceId: 'phone-a' });
    expect(reuse.body.error.code).toBe('TOKEN_REUSED');
    expect((await ctx.http.post(API + '/auth/refresh').send({ refreshToken: newer, deviceId: 'phone-a' })).body.error.code).toBe('TOKEN_REUSED');
  });
  it('11. an employee token cannot call admin endpoints', async () => {
    expect((await E1.get('/admin/live')).body.error.code).toBe('FORBIDDEN');
  });
});

describe('attendance', () => {
  it('12. punch-in needs consent first', async () => {
    expect((await punchIn(E1, 'sess-e1-000001')).body.error.code).toBe('CONSENT_REQUIRED');
    expect((await E1.post('/mobile/consent').send({ consentVersion: '1' })).body.data.recorded).toBe(true);
  });
  it('13. rejects a mock location and a failed face check', async () => {
    expect((await punchIn(E1, 'sess-e1-mock01', { isMock: 'true' })).body.error.code).toBe('MOCK_LOCATION');
    expect((await punchIn(E1, 'sess-e1-face01', { faceCheck: JSON.stringify({ faces: 1, blinkPassed: false }) })).body.error.code).toBe('FACE_CHECK_FAILED');
  });
  it('14. rejects non-images and strips EXIF from the selfie', async () => {
    const bad = await punchIn(E1, 'sess-e1-file01').attach('selfie', Buffer.from('not an image at all'), 'x.jpg');
    expect(bad.body.error.code).toBe('INVALID_FILE');
    const r = await punchIn(E1, 'sess-e1-000001', { deviceState: JSON.stringify({ isRooted: true, batteryPct: 80 }) }).attach('selfie', JPEG, 'selfie.jpg');
    expect(r.status).toBe(200);
    sessionId = r.body.data.session.id;
    expect(r.body.data.session.punchInFlags).toContain('ROOTED');
    const id = r.body.data.session.punchInSelfieId as string;
    expect(id.startsWith('fieldtrack/1/selfies/')).toBe(true);
    expect(stored.get(id)?.includes(Buffer.from('Exif'))).toBe(false);
  });
  it('15. punch-in is idempotent on clientSessionId and blocks a second session', async () => {
    const again = await punchIn(E1, 'sess-e1-000001');
    expect(again.body.data.session.id).toBe(sessionId);
    expect(again.body.data.replayed).toBe(true);
    expect((await punchIn(E1, 'sess-e1-000002')).body.error.code).toBe('ALREADY_ON_DUTY');
  });
  it('16. admin can fetch a short-lived signed selfie URL', async () => {
    const d = await adm(admin).get('/admin/sessions/' + sessionId);
    const r = await adm(admin).get('/admin/files/' + d.body.data.punchInSelfieKey);
    expect(r.body.data.url).toContain('https://files.test/');
  });
});

describe('location ingestion', () => {
  const base = Date.now();
  it('17. accepts points and reports duplicates idempotently', async () => {
    const now = Date.now();
    const points = Array.from({ length: 6 }, (_, i) => ({ clientPointId: `p-still-${i}`, lat: r7(28.6315 + north(i % 2 ? 3 : -3)), lng: 77.2167, accuracyM: 8, recordedAt: now - 6000 + i * 1000, batteryPct: 70 }));
    const r = await E1.post('/mobile/locations/batch').send({ sessionId, points });
    expect(r.body.data.accepted).toHaveLength(6);
    const again = await E1.post('/mobile/locations/batch').send({ sessionId, points });
    expect(again.body.data.accepted).toHaveLength(0);
    expect(again.body.data.duplicates).toHaveLength(6);
  });
  it('18. rejects out-of-session, future, too old and 0,0 points', async () => {
    const now = Date.now();
    const r = await E1.post('/mobile/locations/batch').send({
      sessionId,
      points: [
        { clientPointId: 'p-before-01', lat: 28.63, lng: 77.21, recordedAt: now - 10 * 60000 },
        { clientPointId: 'p-future-01', lat: 28.63, lng: 77.21, recordedAt: now + 10 * 60000 },
        { clientPointId: 'p-tooold-01', lat: 28.63, lng: 77.21, recordedAt: now - 8 * 86400000 },
        { clientPointId: 'p-zero-0001', lat: 0, lng: 0, recordedAt: now },
      ],
    });
    const codes = Object.fromEntries(r.body.data.rejected.map((x: { id: string; code: string }) => [x.id, x.code]));
    expect(codes).toEqual({ 'p-before-01': 'OUT_OF_SESSION', 'p-future-01': 'FUTURE_TIME', 'p-tooold-01': 'TOO_OLD', 'p-zero-0001': 'INVALID_COORD' });
  });
  it('19. validates the whole batch shape', async () => {
    const r = await E1.post('/mobile/locations/batch').send({ sessionId, points: [{ clientPointId: 'short', lat: 99, lng: 77, recordedAt: 'x' }] });
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
    expect(r.body.error.details.length).toBeGreaterThanOrEqual(3);
  });
  it('20. flags mock and jump points, excludes them from km, raises alerts', async () => {
    const now = Date.now();
    const pts = [
      { clientPointId: 'p-jit-0001', lat: 28.6315, lng: 77.2167, accuracyM: 10, recordedAt: now + 1000 },
      { clientPointId: 'p-jit-0002', lat: r7(28.6315 + north(5)), lng: 77.2167, accuracyM: 10, recordedAt: now + 2000 },
      { clientPointId: 'p-jit-0003', lat: r7(28.6315 - north(4)), lng: 77.2167, accuracyM: 10, recordedAt: now + 3000 },
      { clientPointId: 'p-mock-001', lat: 28.7, lng: 77.3, accuracyM: 5, recordedAt: now + 4000, isMock: true },
      { clientPointId: 'p-jump-001', lat: 29.5, lng: 77.2167, accuracyM: 5, recordedAt: now + 5000 },
    ];
    const r = await E1.post('/mobile/locations/batch').send({ sessionId, points: pts });
    expect(r.body.data.accepted).toHaveLength(5);
    const rows = await db.q<{ client_point_id: string; flags: number }>('SELECT client_point_id, flags FROM location_points WHERE session_id = ?', [Number(sessionId)]);
    const f = Object.fromEntries(rows.map((x) => [x.client_point_id, x.flags]));
    expect(f['p-mock-001'] & POINT_FLAGS.MOCK).toBeTruthy();
    expect(f['p-jump-001'] & POINT_FLAGS.JUMP).toBeTruthy();
    await ctx.app.get(JobRunner).runNow('x', async () => undefined);
    await sleep(2500);
    const s = await db.one<{ total_distance_m: number }>('SELECT total_distance_m FROM work_sessions WHERE id = ?', [Number(sessionId)]);
    expect(s?.total_distance_m).toBe(0);
    const alerts = await adm(admin).get('/admin/alerts?type=MOCK_LOCATION&status=OPEN');
    expect(alerts.body.data.filter((a: { sessionId: string | null }) => a.sessionId === sessionId)).toHaveLength(1);
  });
  it('21. a 1 km walk counts ~1 km and the route is an encoded polyline', async () => {
    const now = Date.now();
    const pts = Array.from({ length: 11 }, (_, i) => ({ clientPointId: `p-km-${String(i).padStart(4, '0')}`, lat: r7(28.6315 + north(i * 100)), lng: 77.2167, accuracyM: 6, recordedAt: now + 6000 + i * 5000, speedMps: 20 }));
    await E1.post('/mobile/locations/batch').send({ sessionId, points: pts });
    await sleep(2500);
    const s = await adm(admin).get('/admin/sessions/' + sessionId);
    expect(s.body.data.totalDistanceM).toBeGreaterThan(950);
    expect(s.body.data.totalDistanceM).toBeLessThan(1100);
    const route = await adm(admin).get(`/admin/sessions/${sessionId}/route?simplify=true`);
    expect(route.body.data.segments[0].polyline.length).toBeGreaterThan(4);
    const raw = await adm(admin).get(`/admin/sessions/${sessionId}/route?simplify=false&limit=5`);
    expect(raw.body.data.length).toBeGreaterThan(0);
  });
  it('22. a batch for someone else\'s session is refused', async () => {
    const r2 = await empLogin('E002', 'phone-e2');
    const E2 = emp(r2.body.data.accessToken, 'phone-e2');
    const r = await E2.post('/mobile/locations/batch').send({ sessionId, points: [{ clientPointId: 'p-steal-01', lat: 28.6, lng: 77.2, recordedAt: Date.now() }] });
    expect(r.body.error.code).toBe('SESSION_NOT_OPEN');
  });
  it('23. GPS_OFF event raises a critical alert and sets live status; GPS_ON resolves it', async () => {
    const r = await E1.post('/mobile/events/batch').send({ events: [{ clientEventId: 'ev-gps-off-1', sessionId, type: 'GPS_OFF', occurredAt: Date.now() - 1000 }] });
    expect(r.body.data.accepted).toEqual(['ev-gps-off-1']);
    let live = (await adm(admin).get('/admin/live')).body.data.find((x: { employeeCode: string }) => x.employeeCode === 'E001');
    expect(live.status).toBe('GPS_OFF');
    expect((await adm(admin).get('/admin/alerts?type=GPS_OFF&status=OPEN')).body.data.length).toBe(1);
    await E1.post('/mobile/events/batch').send({ events: [{ clientEventId: 'ev-gps-on-1', sessionId, type: 'GPS_ON', occurredAt: Date.now() }] });
    expect((await adm(admin).get('/admin/alerts?type=GPS_OFF&status=OPEN')).body.data.length).toBe(0);
    live = (await adm(admin).get('/admin/live')).body.data.find((x: { employeeCode: string }) => x.employeeCode === 'E001');
    expect(live.status).not.toBe('GPS_OFF');
    const dup = await E1.post('/mobile/events/batch').send({ events: [{ clientEventId: 'ev-gps-on-1', sessionId, type: 'GPS_ON', occurredAt: Date.now() }] });
    expect(dup.body.data.duplicates).toEqual(['ev-gps-on-1']);
  });
  it('24. heartbeat updates the device and live state', async () => {
    const r = await E1.post('/mobile/heartbeat').send({ sessionId, pendingPoints: 3, deviceState: { batteryPct: 55, locationEnabled: true } });
    expect(r.body.data.sessionOpen).toBe(true);
    const d = await db.one<{ last_state: unknown }>("SELECT last_state FROM devices WHERE device_id = 'phone-a'");
    expect(JSON.stringify(d?.last_state)).toContain('55');
  });
  it('25. NO_SIGNAL is raised after silence and cleared by the next point', async () => {
    await db.exec('UPDATE work_sessions SET last_point_at = NOW(3) - INTERVAL 1 HOUR, punch_in_received_at = NOW(3) - INTERVAL 1 HOUR WHERE id = ?', [Number(sessionId)]);
    const live = ctx.app.get(DbService);
    await live.exec("UPDATE live_state SET data = JSON_SET(data, '$.lastHeartbeatAt', '2020-01-01T00:00:00.000Z') WHERE employee_id = 1");
    await ctx.app.get(RulesService).alertRules();
    expect((await adm(admin).get('/admin/alerts?type=NO_SIGNAL&status=OPEN')).body.data.length).toBe(1);
    await E1.post('/mobile/locations/batch').send({ sessionId, points: [{ clientPointId: 'p-back-001', lat: 28.6405, lng: 77.2167, accuracyM: 6, recordedAt: Date.now() }] });
    expect((await adm(admin).get('/admin/alerts?type=NO_SIGNAL&status=OPEN')).body.data.length).toBe(0);
  });
});

describe('dashboard scoping and admin actions', () => {
  it('26. live and summary show on-duty employees', async () => {
    const s = await adm(admin).get('/admin/dashboard/summary');
    expect(s.body.data.onDuty).toBe(1);
    expect(s.body.data.employees).toBe(5);
  });
  it('27. a manager sees only their team', async () => {
    const list = await adm(manager).get('/admin/employees');
    expect(list.body.data.map((e: { team: string }) => e.team).every((t: string) => t === 'North')).toBe(true);
    const south = await adm(admin).get('/admin/employees?team=South');
    const id = south.body.data[0].id;
    expect((await adm(manager).get('/admin/employees/' + id)).status).toBe(404);
    expect((await adm(manager).get('/admin/users')).body.error.code).toBe('FORBIDDEN');
    expect((await adm(manager).get('/admin/live')).body.data.every((e: { team: string }) => e.team === 'North')).toBe(true);
  });
  it('28. employee create validates all fields and is idempotent', async () => {
    const bad = await adm(admin).post('/admin/employees').send({ employeeCode: 'x', name: '1', phone: '123', password: 'a' });
    expect(bad.body.error.details.length).toBeGreaterThanOrEqual(4);
    const body = { employeeCode: 'E100', name: 'New Person', phone: '9123456780', password: 'pass-word-9', team: 'South' };
    const a = await adm(admin).post('/admin/employees').set('X-Idempotency-Key', 'create-e100').send(body);
    const b = await adm(admin).post('/admin/employees').set('X-Idempotency-Key', 'create-e100').send(body);
    expect(a.body.data.id).toBe(b.body.data.id);
    expect((await adm(admin).post('/admin/employees').send(body)).body.error.code).toBe('DUPLICATE');
  });
  it('29. CSV import reports per-row errors', async () => {
    const csv = 'employeeCode,name,phone,password,team\nE200,Good Row,9000000001,pass-word-1,North\nbad,X,1,a,North\n';
    const r = await adm(admin).post('/admin/employees/import').attach('file', Buffer.from(csv), 'staff.csv');
    expect(r.body.data.created).toBe(1);
    expect(r.body.data.rows[1].ok).toBe(false);
    expect(r.body.data.rows[1].errors.length).toBeGreaterThanOrEqual(3);
  });
  it('30. settings are validated and reach /mobile/config', async () => {
    expect((await adm(admin).put('/admin/settings').send({ trackingIntervalSec: 5, bogus: 1 })).body.error.code).toBe('VALIDATION_FAILED');
    const ok = await adm(admin).put('/admin/settings').send({ trackingIntervalSec: 90 });
    expect(ok.body.data.settings.trackingIntervalSec).toBe(90);
    expect(pushes.some((p) => p.data.type === 'CONFIG_UPDATED')).toBe(true);
    expect((await E1.get('/mobile/config')).body.data.trackingIntervalSec).toBe(90);
  });
  it('31. app versions: register, latest, and the minimum version gate', async () => {
    const v = await adm(admin).post('/admin/app-versions').send({ versionCode: 5, versionName: '1.0.5', downloadUrl: 'https://example.com/ft.apk', sha256: 'a'.repeat(64), minSupportedCode: 3, forceUpdate: true });
    expect(v.status).toBe(201);
    expect((await E1.get('/mobile/app-version/latest')).body.data.versionCode).toBe(5);
    await adm(admin).put('/admin/settings').send({ minSupportedVersionCode: 4 });
    const r3 = await empLogin('E003', 'phone-e3');
    const E3 = emp(r3.body.data.accessToken, 'phone-e3');
    await E3.post('/mobile/consent').send({ consentVersion: '1' });
    const old = await punchIn(E3, 'sess-e3-old001').set('X-App-Version', '3');
    expect(old.body.error.code).toBe('APP_VERSION_UNSUPPORTED');
    await adm(admin).put('/admin/settings').send({ minSupportedVersionCode: 1 });
  });
  it('32. selfie required without storage gives STORAGE_UNAVAILABLE', async () => {
    const files = ctx.app.get(FileService);
    files.useStore({ configured: false, upload: async () => ({ publicId: '', bytes: 0 }), signedUrl: () => '', delete: async () => undefined });
    await adm(admin).put('/admin/settings').send({ selfieRequiredOnPunchIn: true });
    const r3 = await empLogin('E003', 'phone-e3');
    const r = await punchIn(emp(r3.body.data.accessToken, 'phone-e3'), 'sess-e3-nostore');
    expect(r.body.error.code).toBe('STORAGE_UNAVAILABLE');
    expect(r.status).toBe(503);
    files.useStore(new MemoryStore());
    await adm(admin).put('/admin/settings').send({ selfieRequiredOnPunchIn: false });
  });
  it('33. WebSocket: admin gets location events, manager only their team', async () => {
    const r4 = await empLogin('E003', 'phone-e3');
    const E3 = emp(r4.body.data.accessToken, 'phone-e3');
    const p = await punchIn(E3, 'sess-e3-ws0001');
    const s3 = p.body.data.session.id;
    const adminMsgs: string[] = [];
    const mgrMsgs: string[] = [];
    const a = new WebSocket(`ws://${ctx.url}/ws?token=${admin}`);
    const m = new WebSocket(`ws://${ctx.url}/ws?token=${manager}`);
    a.on('message', (x) => adminMsgs.push(String(x)));
    m.on('message', (x) => mgrMsgs.push(String(x)));
    await Promise.all([new Promise((r) => a.on('open', r)), new Promise((r) => m.on('open', r))]);
    await sleep(5200);
    await E3.post('/mobile/locations/batch').send({ sessionId: s3, points: [{ clientPointId: 'p-ws-00001', lat: 28.6316, lng: 77.2168, accuracyM: 5, recordedAt: Date.now() }] });
    await sleep(800);
    a.close();
    m.close();
    expect(adminMsgs.some((x) => x.includes('"employee.location"') && x.includes('"employeeId":"3"'))).toBe(true);
    expect(mgrMsgs.some((x) => x.includes('"employeeId":"3"'))).toBe(false);
    const bad = new WebSocket(`ws://${ctx.url}/ws?token=nope`);
    await new Promise((r) => bad.on('error', r));
  });
  it('34. force close ends the session and pushes FORCE_PUNCH_OUT', async () => {
    const list = await adm(admin).get('/admin/employees?search=E003');
    const sessions = await adm(admin).get(`/admin/employees/${list.body.data[0].id}/sessions`);
    const open = sessions.body.data.find((s: { status: string }) => s.status === 'OPEN');
    const r = await adm(admin).post(`/admin/sessions/${open.id}/force-close`);
    expect(r.body.data.session.status).toBe('FORCE_CLOSED');
    expect(pushes.some((p) => p.data.type === 'FORCE_PUNCH_OUT')).toBe(true);
    expect((await adm(admin).post(`/admin/sessions/${open.id}/force-close`)).body.error.code).toBe('SESSION_NOT_OPEN');
  });
  it('35. punch-out closes the session; late sync is still accepted, foreign sessions are not', async () => {
    const r = await E1.post('/mobile/attendance/punch-out').field('sessionId', sessionId).field('lat', '28.64').field('lng', '77.2167').field('reason', 'MANUAL');
    expect(r.body.data.session.status).toBe('CLOSED');
    const late = await E1.post('/mobile/locations/batch').send({ sessionId, points: [{ clientPointId: 'p-late-0001', lat: 28.6406, lng: 77.2167, accuracyM: 5, recordedAt: Date.now() - 1000 }] });
    expect(late.body.data.accepted).toEqual(['p-late-0001']);
    const unknown = await E1.post('/mobile/locations/batch').send({ sessionId: '999999', points: [{ clientPointId: 'p-unknown-01', lat: 28.64, lng: 77.21, recordedAt: Date.now() }] });
    expect(unknown.body.error.code).toBe('SESSION_NOT_OPEN');
    const today = await E1.get('/mobile/attendance/today');
    expect(today.body.data.openSession).toBeNull();
    const live = (await adm(admin).get('/admin/live')).body.data.find((x: { employeeCode: string }) => x.employeeCode === 'E001');
    expect(live.status).toBe('OFF_DUTY');
    const tl = await adm(admin).get(`/admin/sessions/${sessionId}/timeline`);
    expect(tl.body.data.items[0].kind).toBe('PUNCH_IN');
    expect(tl.body.data.items.some((i: { kind: string }) => i.kind === 'PUNCH_OUT')).toBe(true);
  });
  it('36. reset device logs the old phone out and allows a new one', async () => {
    const list = await adm(admin).get('/admin/employees?search=E001');
    const id = list.body.data[0].id;
    const r = await adm(admin).post(`/admin/employees/${id}/reset-device`);
    expect(r.body.data.previousDeviceId).toBe('phone-a');
    expect(pushes.some((p) => p.data.type === 'DEVICE_UNBOUND')).toBe(true);
    expect((await E1.get('/mobile/me')).body.error.code).toBe('DEVICE_NOT_BOUND');
    expect((await empLogin('E001', 'phone-b')).status).toBe(200);
  });
  it('37. manager cannot reset devices; audit log records actions', async () => {
    const list = await adm(admin).get('/admin/employees?search=E002');
    expect((await adm(manager).post(`/admin/employees/${list.body.data[0].id}/reset-device`)).body.error.code).toBe('FORBIDDEN');
    const audit = await adm(admin).get('/admin/audit-logs?limit=100');
    const actions = audit.body.data.map((a: { action: string }) => a.action);
    for (const a of ['auth.employee_login', 'auth.employee_login_failed', 'employee.reset_device', 'attendance.force_close', 'settings.update', 'employee.create']) expect(actions).toContain(a);
  });
  it('38. alerts can be acknowledged then resolved', async () => {
    const open = await adm(admin).get('/admin/alerts?status=OPEN&limit=1');
    const id = open.body.data[0].id;
    expect((await adm(admin).patch('/admin/alerts/' + id).send({ status: 'ACKNOWLEDGED', note: 'Looking' })).body.data.status).toBe('ACKNOWLEDGED');
    expect((await adm(admin).patch('/admin/alerts/' + id).send({ status: 'RESOLVED', note: '<b>done</b>' })).body.data.resolutionNote).toBe('done');
  });
});
