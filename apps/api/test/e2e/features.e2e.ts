import { DbService } from '../../src/db/db.service';
import { FileService, FileStore } from '../../src/files/file.service';
import { NotificationsService } from '../../src/notifications/notifications.service';
import { boot, Ctx, resetDatabase, sleep } from './helpers';

// Covers visits, clients, geofences, reports and exports.
// Uses E003/E004 (South team, no manager) so it never touches the browser-test devices.

const API = '/api/v1';
let ctx: Ctx;
let db: DbService;

class MemoryStore implements FileStore {
  configured = true;
  private n = 0;
  async upload(_d: Buffer, folder: string) {
    return { publicId: `${folder}/${++this.n}`, bytes: _d.length };
  }
  signedUrl(id: string) {
    return `https://files.test/${id}`;
  }
  async delete() {}
}

const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const istDaysAgo = (d: number) => new Date(Date.now() + 5.5 * 3600000 - d * 86400000).toISOString().slice(0, 10);

function emp(token: string, deviceId: string) {
  const h = { Authorization: 'Bearer ' + token, 'X-Device-Id': deviceId };
  return {
    get: (p: string) => ctx.http.get(API + p).set(h),
    post: (p: string) => ctx.http.post(API + p).set(h),
  };
}
const adm = (t: string) => ({
  get: (p: string) => ctx.http.get(API + p).set('Authorization', 'Bearer ' + t),
  post: (p: string) => ctx.http.post(API + p).set('Authorization', 'Bearer ' + t),
  patch: (p: string) => ctx.http.patch(API + p).set('Authorization', 'Bearer ' + t),
  del: (p: string) => ctx.http.delete(API + p).set('Authorization', 'Bearer ' + t),
});

async function login(code: string, deviceId: string) {
  const r = await ctx.http.post(API + '/auth/employee/login').send({ employeeCode: code, password: 'test1234', device: { deviceId, model: 'Pixel 8', manufacturer: 'Google' } });
  expect(r.status).toBe(200);
  return emp(r.body.data.accessToken, deviceId);
}
async function adminToken(email: string, password: string) {
  const r = await ctx.http.post(API + '/auth/admin/login').send({ email, password });
  return r.body.data.accessToken as string;
}

let admin: ReturnType<typeof adm>;
let manager: ReturnType<typeof adm>;
let E3: ReturnType<typeof emp>;
let E4: ReturnType<typeof emp>;
let sessionId = '';
const clientIds: Record<string, string> = {};

beforeAll(async () => {
  await resetDatabase();
  ctx = await boot();
  db = ctx.app.get(DbService);
  ctx.app.get(FileService).useStore(new MemoryStore());
  ctx.app.get(NotificationsService).setSender({ send: async () => undefined });
  admin = adm(await adminToken('admin@test.local', 'admin-pass-1'));
  manager = adm(await adminToken('manager@fieldtrack.local', 'test1234'));
  E3 = await login('E003', 'feat-phone-3');
  E4 = await login('E004', 'feat-phone-4');
  for (const c of (await admin.get('/admin/clients')).body.data) clientIds[c.name] = c.id;
});

afterAll(async () => {
  await ctx.close();
});

describe('clients', () => {
  let created = '';
  it('C1. lists the seeded clients with paging meta', async () => {
    const r = await admin.get('/admin/clients?limit=2');
    expect(r.body.data).toHaveLength(2);
    expect(r.body.meta.nextCursor).toBeTruthy();
    const next = await admin.get('/admin/clients?limit=2&cursor=' + encodeURIComponent(r.body.meta.nextCursor));
    expect(next.body.data.length).toBeGreaterThanOrEqual(1);
    expect(next.body.data[0].id).not.toBe(r.body.data[0].id);
  });
  it('C2. rejects a bad phone, an out-of-range radius and too many decimals', async () => {
    const r = await admin.post('/admin/clients').send({ name: 'Bad', phone: '12345', lat: 28.12345678, lng: 77.2, radiusM: 5000 });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
    const fields = r.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['phone', 'lat', 'radiusM']));
  });
  it('C3. create is idempotent on X-Idempotency-Key and starts verified', async () => {
    const body = { name: 'Mehta Hardware', phone: '9811122233', type: 'Retail', address: 'Karol Bagh', lat: 28.6519, lng: 77.1909, radiusM: 150 };
    const a = await admin.post('/admin/clients').set('X-Idempotency-Key', 'client-create-1').send(body);
    const b = await admin.post('/admin/clients').set('X-Idempotency-Key', 'client-create-1').send(body);
    expect(a.status).toBe(201);
    expect(b.body.data.id).toBe(a.body.data.id);
    expect(a.body.data.verified).toBe(true);
    expect(a.body.data.radiusM).toBe(150);
    created = a.body.data.id;
    expect((await admin.get('/admin/clients?search=mehta')).body.data.map((c: { id: string }) => c.id)).toEqual([created]);
  });
  it('C4. update changes fields and records before/after in the audit log', async () => {
    const r = await admin.patch('/admin/clients/' + created).send({ radiusM: 200, address: 'Karol Bagh Market' });
    expect(r.body.data.radiusM).toBe(200);
    const audit = await admin.get('/admin/audit-logs?entity=client');
    const row = audit.body.data.find((a: { action: string; entityId: string }) => a.action === 'client.update' && a.entityId === created);
    expect(row).toBeTruthy();
  });
  it('C5. a manager can edit but not delete; admin delete hides the client', async () => {
    expect((await manager.del('/admin/clients/' + created)).body.error.code).toBe('FORBIDDEN');
    expect((await admin.del('/admin/clients/' + created)).body.data.deleted).toBe(true);
    expect((await admin.get('/admin/clients?search=mehta')).body.data).toHaveLength(0);
    expect((await admin.patch('/admin/clients/' + created).send({ name: 'Ghost' })).body.error.code).toBe('NOT_FOUND');
  });
  it('C6. the phone sees nearby clients sorted by distance', async () => {
    const r = await E3.get('/mobile/clients?lat=28.6315&lng=77.2167&radiusM=3000');
    expect(r.status).toBe(200);
    expect(r.body.data[0].name).toBe('Sharma Traders');
    expect(r.body.data[0].distanceM).toBe(0);
    const d = r.body.data.map((c: { distanceM: number }) => c.distanceM);
    expect([...d].sort((x, y) => x - y)).toEqual(d);
    expect((await E3.get('/mobile/clients?lat=999&lng=77')).body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('visits', () => {
  let visitId = '';
  const checkIn = (e: ReturnType<typeof emp>, fields: Record<string, string>) => {
    let req = e.post('/mobile/visits/check-in');
    for (const [k, v] of Object.entries({ recordedAt: String(Date.now()), accuracyM: '10', ...fields })) req = req.field(k, v);
    return req;
  };

  it('V1. check-in needs an open session', async () => {
    const r = await checkIn(E3, { clientVisitId: 'visit-e3-none', sessionId: '999999', clientId: clientIds['Sharma Traders'], lat: '28.6315', lng: '77.2167' });
    expect(r.body.error.code).toBe('SESSION_NOT_OPEN');
    await E3.post('/mobile/consent').send({ consentVersion: '1' });
    const p = await E3.post('/mobile/attendance/punch-in').field('clientSessionId', 'feat-sess-e3-1').field('lat', '28.6315').field('lng', '77.2167').field('accuracyM', '8').field('recordedAt', String(Date.now()));
    expect(p.status).toBe(200);
    sessionId = p.body.data.session.id;
  });
  it('V2. needs exactly one of clientId or newClient', async () => {
    const both = await checkIn(E3, { clientVisitId: 'visit-e3-both', sessionId, clientId: clientIds['Sharma Traders'], newClient: JSON.stringify({ name: 'X Co' }), lat: '28.6315', lng: '77.2167' });
    expect(both.body.error.code).toBe('VALIDATION_FAILED');
    const none = await checkIn(E3, { clientVisitId: 'visit-e3-none2', sessionId, lat: '28.6315', lng: '77.2167' });
    expect(none.body.error.code).toBe('VALIDATION_FAILED');
  });
  it('V3. checks in at a known client with no flags, idempotently', async () => {
    const f = { clientVisitId: 'visit-e3-000001', sessionId, clientId: clientIds['Sharma Traders'], lat: '28.6315', lng: '77.2167', note: '<b>Met</b> owner' };
    const r = await checkIn(E3, f);
    expect(r.status).toBe(200);
    visitId = r.body.data.visit.id;
    expect(r.body.data.visit.flags).toEqual([]);
    expect(r.body.data.visit.checkInDistanceFromClientM).toBe(0);
    expect(r.body.data.visit.note).toBe('Met owner');
    const again = await checkIn(E3, f);
    expect(again.body.data.replayed).toBe(true);
    expect(again.body.data.visit.id).toBe(visitId);
  });
  it('V4. blocks a second open visit and another employee cannot reuse the id', async () => {
    const r = await checkIn(E3, { clientVisitId: 'visit-e3-000002', sessionId, clientId: clientIds['Gupta Medicals'], lat: '28.6315', lng: '77.2167' });
    expect(r.body.error.code).toBe('CONFLICT');
    await E4.post('/mobile/consent').send({ consentVersion: '1' });
    const p = await E4.post('/mobile/attendance/punch-in').field('clientSessionId', 'feat-sess-e4-1').field('lat', '28.6315').field('lng', '77.2167').field('accuracyM', '8').field('recordedAt', String(Date.now()));
    const stolen = await checkIn(E4, { clientVisitId: 'visit-e3-000001', sessionId: p.body.data.session.id, clientId: clientIds['Sharma Traders'], lat: '28.6315', lng: '77.2167' });
    expect(stolen.body.error.code).toBe('CONFLICT');
  });
  it('V5. check-out sets the outcome, flags a short visit and is idempotent', async () => {
    expect((await E3.post(`/mobile/visits/${visitId}/check-out`).field('outcome', 'MAYBE_LATER')).body.error.code).toBe('VALIDATION_FAILED');
    const r = await E3.post(`/mobile/visits/${visitId}/check-out`).field('outcome', 'ORDER').field('lat', '28.6315').field('lng', '77.2167');
    expect(r.status).toBe(200);
    expect(r.body.data.visit.outcome).toBe('ORDER');
    expect(r.body.data.visit.flags).toContain('SHORT_VISIT');
    expect(r.body.data.visit.durationS).toBeGreaterThanOrEqual(0);
    expect((await E3.post(`/mobile/visits/${visitId}/check-out`).field('outcome', 'NOT_INTERESTED')).body.data.replayed).toBe(true);
    expect((await E4.post(`/mobile/visits/${visitId}/check-out`).field('outcome', 'NOT_INTERESTED')).body.error.code).toBe('NOT_FOUND');
  });
  it('V6. flags a check-in far from the client', async () => {
    const r = await checkIn(E3, { clientVisitId: 'visit-e3-000003', sessionId, clientId: clientIds['Gupta Medicals'], lat: '28.6315', lng: '77.2167' });
    expect(r.body.data.visit.flags).toContain('FAR_FROM_CLIENT');
    expect(r.body.data.visit.checkInDistanceFromClientM).toBeGreaterThan(1000);
    await E3.post(`/mobile/visits/${r.body.data.visit.id}/check-out`).field('outcome', 'NOT_INTERESTED');
  });
  it('V7. a new client from the phone is created unverified, then verified by a manager', async () => {
    const r = await checkIn(E3, { clientVisitId: 'visit-e3-000004', sessionId, newClient: JSON.stringify({ name: 'Bansal Kirana', phone: '9822233344' }), lat: '28.6400', lng: '77.2200' });
    expect(r.status).toBe(200);
    expect(r.body.data.visit.flags).toContain('NEW_CLIENT_UNVERIFIED');
    await E3.post(`/mobile/visits/${r.body.data.visit.id}/check-out`).field('outcome', 'FOLLOW_UP');
    const pending = await admin.get('/admin/clients?verified=false');
    const nc = pending.body.data.find((c: { name: string }) => c.name === 'Bansal Kirana');
    expect(nc.createdByName).toBe('Imran Khan');
    expect(nc.visitCount).toBe(1);
    expect((await manager.post(`/admin/clients/${nc.id}/verify`)).body.data.verified).toBe(true);
    expect((await admin.get('/admin/clients?verified=false')).body.data.find((c: { name: string }) => c.name === 'Bansal Kirana')).toBeUndefined();
  });
  it('V8. the phone lists its visits for the session', async () => {
    const r = await E3.get('/mobile/visits?sessionId=' + sessionId);
    expect(r.body.data).toHaveLength(3);
    expect(r.body.data.every((v: { checkOutAt: string | null }) => v.checkOutAt)).toBe(true);
  });
  it('V9. admin filters visits; a North manager cannot see South visits', async () => {
    const all = await admin.get('/admin/visits?includeOld=true');
    expect(all.body.data).toHaveLength(3);
    const flagged = await admin.get('/admin/visits?flagged=true&includeOld=true');
    expect(flagged.body.data).toHaveLength(3);
    const orders = await admin.get('/admin/visits?outcome=ORDER');
    expect(orders.body.data.map((v: { id: string }) => v.id)).toEqual([visitId]);
    expect((await admin.get('/admin/visits?from=2024-01-01&to=2026-12-31')).body.error.code).toBe('VALIDATION_FAILED');
    expect((await manager.get('/admin/visits')).body.data).toHaveLength(0);
  });
});

describe('geofences', () => {
  let gid = '';
  const square = [[77.2, 28.6], [77.21, 28.6], [77.21, 28.61], [77.2, 28.61]];
  it('G1. lists the seeded office for managers too', async () => {
    const r = await manager.get('/admin/geofences');
    expect(r.body.data.map((g: { name: string }) => g.name)).toContain('Head office');
  });
  it('G2. validates circle radius and polygon rings', async () => {
    const small = await admin.post('/admin/geofences').send({ name: 'Tiny', type: 'ZONE', shapeType: 'CIRCLE', geometry: { lat: 28.6, lng: 77.2, radiusM: 10 } });
    expect(small.body.error.code).toBe('VALIDATION_FAILED');
    const tri = await admin.post('/admin/geofences').send({ name: 'Tri', type: 'ZONE', shapeType: 'POLYGON', geometry: { coordinates: [square.slice(0, 3)] } });
    expect(tri.body.error.code).toBe('VALIDATION_FAILED');
    const flipped = await admin.post('/admin/geofences').send({ name: 'Flip', type: 'ZONE', shapeType: 'POLYGON', geometry: { coordinates: [square.map(([a, b]) => [b, a + 100])] } });
    expect(flipped.body.error.code).toBe('VALIDATION_FAILED');
    const badType = await admin.post('/admin/geofences').send({ name: 'Bad', type: 'PARK', shapeType: 'CIRCLE', geometry: { lat: 28.6, lng: 77.2, radiusM: 100 } });
    expect(badType.body.error.code).toBe('VALIDATION_FAILED');
  });
  it('G3. only admins create; an open ring is closed on save', async () => {
    const body = { name: 'Connaught zone', type: 'RESTRICTED', shapeType: 'POLYGON', geometry: { coordinates: [square] } };
    expect((await manager.post('/admin/geofences').send(body)).body.error.code).toBe('FORBIDDEN');
    const r = await admin.post('/admin/geofences').send(body);
    expect(r.status).toBe(201);
    gid = r.body.data.id;
    const ring = r.body.data.geometry.coordinates[0];
    expect(ring).toHaveLength(5);
    expect(ring[4]).toEqual(ring[0]);
    expect(r.body.data.active).toBe(true);
  });
  it('G4. patch can deactivate and switch to a circle', async () => {
    expect((await admin.patch('/admin/geofences/' + gid).send({ active: false })).body.data.active).toBe(false);
    const r = await admin.patch('/admin/geofences/' + gid).send({ shapeType: 'CIRCLE', geometry: { lat: 28.605, lng: 77.205, radiusM: 400 } });
    expect(r.body.data.shapeType).toBe('CIRCLE');
    expect(r.body.data.geometry).toEqual({ lat: 28.605, lng: 77.205, radiusM: 400 });
  });
  it('G5. delete removes it from the list', async () => {
    expect((await admin.del('/admin/geofences/' + gid)).body.data.deleted).toBe(true);
    expect((await admin.get('/admin/geofences')).body.data.find((g: { id: string }) => g.id === gid)).toBeUndefined();
    expect((await admin.patch('/admin/geofences/' + gid).send({ active: true })).body.error.code).toBe('NOT_FOUND');
  });
});

describe('reports', () => {
  const today = istToday();
  it('R1. daily shows today for every employee with visit counts', async () => {
    const r = await admin.get(`/admin/reports/daily?from=${today}&to=${today}`);
    expect(r.status).toBe(200);
    const imran = r.body.data.items.find((i: { employeeCode: string }) => i.employeeCode === 'E003');
    expect(imran.visits).toBe(3);
    expect(imran.firstIn).toBeTruthy();
    expect(r.body.data.items.length).toBe(5);
  });
  it('R2. attendance, distance and visits honour the team filter', async () => {
    const att = await admin.get(`/admin/reports/attendance?from=${today}&to=${today}&team=South`);
    expect(att.body.data.rows.map((x: { employeeCode: string }) => x.employeeCode).sort()).toEqual(['E003', 'E004']);
    expect(att.body.data.days).toEqual([today]);
    const dist = await admin.get(`/admin/reports/distance?from=${today}&to=${today}`);
    expect(dist.body.data.rows.find((x: { employeeCode: string }) => x.employeeCode === 'E003').sessions).toBe(1);
    const vis = await admin.get(`/admin/reports/visits?from=${today}&to=${today}&team=South`);
    const e3 = vis.body.data.rows.find((x: { employeeCode: string }) => x.employeeCode === 'E003');
    expect(e3.visits).toBe(3);
    expect(e3.flagged).toBe(3);
    expect(vis.body.data.byOutcome).toEqual({ ORDER: 1, NOT_INTERESTED: 1, FOLLOW_UP: 1 });
  });
  it('R3. month attendance view, unknown types and bad ranges', async () => {
    const m = await admin.get('/admin/attendance?month=' + today.slice(0, 7));
    expect(m.body.data.days[0]).toBe(today.slice(0, 7) + '-01');
    expect((await admin.get('/admin/reports/payroll')).body.error.code).toBe('NOT_FOUND');
    expect((await admin.get(`/admin/reports/daily?from=${today}&to=${istDaysAgo(3)}`)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await admin.get(`/admin/reports/daily?from=${istDaysAgo(400)}&to=${today}`)).body.error.code).toBe('VALIDATION_FAILED');
  });
  it('R4. a manager only sees their own team', async () => {
    const r = await manager.get(`/admin/reports/visits?from=${today}&to=${today}`);
    expect(r.body.data.rows.every((x: { team: string }) => x.team === 'North')).toBe(true);
  });
  it('R5. employees cannot read reports', async () => {
    expect((await E3.get('/admin/reports/daily')).body.error.code).toBe('FORBIDDEN');
  });
});

describe('exports', () => {
  const today = istToday();
  it('X1. a small CSV export downloads directly', async () => {
    const r = await admin.get(`/admin/reports/visits/export?from=${today}&to=${today}&format=csv`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.headers['content-disposition']).toContain(`pmc-smart-track-visits-${today}-to-${today}.csv`);
    const text = (r.body as Buffer).toString('utf8').replace(/^﻿/, '');
    expect(text.split(/\r?\n/)[0]).toContain('Code');
    expect(text).toContain('E003');
  });
  it('X2. Excel export is a real xlsx file', async () => {
    const r = await admin.get(`/admin/reports/daily/export?from=${today}&to=${today}&format=xlsx`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(r.headers['content-type']).toContain('spreadsheetml');
    expect((r.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });
  it('X3. a large export runs in the background and only its owner can fetch it', async () => {
    await db.exec(
      `INSERT INTO employees (company_id, employee_code, name, phone, password_hash, team, shift_start, shift_end)
       SELECT company_id, CONCAT('B', LPAD(n, 3, '0')), CONCAT('Bulk ', n), CONCAT('98700', LPAD(n, 5, '0')), password_hash, 'Bulk', '09:30', '18:30'
       FROM employees JOIN (SELECT 1 n UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9 UNION SELECT 10) k
       WHERE employee_code = 'E005'`,
    );
    const start = await admin.get(`/admin/reports/daily/export?from=${istDaysAgo(300)}&to=${today}&format=csv`);
    expect(start.status).toBe(202);
    expect(start.body.data.status).toBe('PENDING');
    const id = start.body.data.exportId as string;
    let status = 'PENDING';
    for (let i = 0; i < 60 && status === 'PENDING'; i++) {
      await sleep(250);
      status = (await admin.get('/admin/exports/' + id)).body.data.status;
    }
    expect(status).toBe('READY');
    const meta = await admin.get('/admin/exports/' + id);
    expect(meta.body.data.rows).toBeGreaterThan(2000);
    const file = await admin.get('/admin/exports/' + id + '/download');
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.text).toContain('Bulk 1');
    expect((await manager.get('/admin/exports/' + id)).body.error.code).toBe('NOT_FOUND');
    expect((await manager.get('/admin/exports/' + id + '/download')).body.error.code).toBe('NOT_FOUND');
  });
  it('X4. exports are audited', async () => {
    const r = await admin.get('/admin/audit-logs?entity=report');
    expect(r.body.data.filter((a: { action: string }) => a.action === 'report.export').length).toBeGreaterThanOrEqual(3);
  });
});

describe('public pages', () => {
  it('serves the landing page at the root, with Login to the dashboard', async () => {
    const r = await ctx.http.get('/');
    expect(r.status).toBe(200);
    expect(r.text).toContain('<title>PMC SMART TRACK | GPS Employee Tracking and Attendance App</title>');
    expect(r.text).toContain('rel="canonical" href="https://tracking.indiapmc.com/"');
    for (const p of ['/robots.txt', '/sitemap.xml']) expect((await ctx.http.get(p)).status).toBe(200);
    expect((await ctx.http.get('/app/visits')).headers['x-robots-tag']).toBe('noindex');
    expect(r.headers['x-robots-tag']).toBeUndefined();
  });

  it('serves the privacy policy page that Google Play links to', async () => {
    const r = await ctx.http.get('/privacy');
    expect(r.status).toBe(200);
    expect(r.text).toContain('<title>Privacy Policy | PMC SMART TRACK</title>');
    expect(r.headers['x-robots-tag']).toBeUndefined();
  });

  it('keeps the browser test pages reachable', async () => {
    for (const p of ['/employee.html', '/admin.html']) expect((await ctx.http.get(p)).status).toBe(200);
  });
});
