import ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as mysql from 'mysql2/promise';
import * as path from 'path';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import request from 'supertest';
import WebSocket from 'ws';
import { ANALYTICS_PAGES } from '../../src/analytics/analytics';
import { ScryptHasher } from '../../src/auth/password.hasher';
import { DbService } from '../../src/db/db.service';
import { initialPartitions } from '../../src/db/partitions';
import { migrationsDir, splitStatements } from '../../src/db/migrator';
import { FileService, FileStore } from '../../src/files/file.service';
import { WsHub } from '../../src/live/ws.hub';
import { NotificationsService } from '../../src/notifications/notifications.service';
import { CompanyAccessService } from '../../src/tenancy/company-access.service';
import { boot, Ctx, DB, resetDatabase, sleep } from './helpers';

// Many companies on one server: no company can see or change another's data. Sign-in codes and live updates included.

const API = '/api/v1';
const PW = 'test1234';
let ctx: Ctx;
let db: DbService;
const pushes: string[] = [];

class MemoryStore implements FileStore {
  configured = true;
  private n = 0;
  async upload(d: Buffer, folder: string) {
    return { publicId: `${folder}/${++this.n}`, bytes: d.length };
  }
  signedUrl(id: string) {
    return `https://files.test/${id}`;
  }
  async delete() {}
}

const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08]), Buffer.from('Exif  '), Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9])]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = any;
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

let ipSeq = 0;
const newIp = () => `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

const call = (method: Method, url: string, headers: Record<string, string> = {}) => ctx.http[method](API + url).set(headers);
const bearer = (token: string): Record<string, string> => ({ Authorization: 'Bearer ' + token });
const as = (headers: Record<string, string>) => ({
  get: (u: string) => call('get', u, headers),
  post: (u: string) => call('post', u, headers),
  put: (u: string) => call('put', u, headers),
  patch: (u: string) => call('patch', u, headers),
});

const ok = (r: Res) => {
  if (r.status >= 300) throw new Error(`${r.req.method} ${r.req.path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.data;
};

async function signup(companyName: string, email: string, phone: string) {
  const r = await call('post', '/public/signup', { 'X-Forwarded-For': newIp() }).send({ companyName, name: 'Boss Person', email, phone, password: PW });
  const data = ok(r);
  return { token: data.accessToken as string, userId: data.user.id as string, companyId: Number(data.user.companyId) };
}

const loginBody = (employeeCode: string, password: string, deviceId: string) => ({ employeeCode, password, device: { deviceId, model: 'Pixel 8', manufacturer: 'Google' } });

async function employeeLogin(code: string, password: string, deviceId: string) {
  const r = await call('post', '/auth/employee/login', { 'X-Forwarded-For': newIp() }).send(loginBody(code, password, deviceId));
  return { res: r, headers: { ...bearer(r.body?.data?.accessToken ?? ''), 'X-Device-Id': deviceId } as Record<string, string> };
}

const binary = (res: Res, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function xlsx(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Businesses');
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ───────────────────────────── route list, read from the running app ─────────────────────────────

interface Route {
  key: string;
  method: Method;
  isPublic: boolean;
  isPlatform: boolean;
  roles: string[];
}

function allRoutes(): Route[] {
  const out: Route[] = [];
  for (const mod of ctx.app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const cls = wrapper.metatype as unknown as { prototype: Record<string, unknown> };
      const base: string = Reflect.getMetadata('path', cls) ?? '';
      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const fn = cls.prototype[name] as object;
        const verb = typeof fn === 'function' ? (Reflect.getMetadata('method', fn) as RequestMethod | undefined) : undefined;
        if (verb === undefined) continue;
        const meta = <T>(k: string) => (Reflect.getMetadata(k, fn) ?? Reflect.getMetadata(k, cls)) as T;
        const full = [base, Reflect.getMetadata('path', fn) as string].join('/').split('/').filter(Boolean).join('/');
        const method = RequestMethod[verb].toLowerCase() as Method;
        out.push({ key: `${method.toUpperCase()} /${full}`, method, isPublic: !!meta('ft:public'), isPlatform: !!meta('ft:platform'), roles: meta<string[]>('ft:roles') ?? [] });
      }
    }
  }
  return out;
}

const companyRoutes = () => allRoutes().filter((r) => !r.isPublic && !r.isPlatform);

// ───────────────────────────── a company with one of everything ─────────────────────────────

interface Company {
  token: string;
  userId: string;
  companyId: number;
  loginCode: string;
  admin: ReturnType<typeof as>;
  managerId: string;
  managerEmail: string;
  managerToken: string;
  adminId: string;
  emp1: string;
  emp2: string;
  e1: Record<string, string>;
  e1Refresh: string;
  clientId: string;
  businessId: string;
  geofenceId: string;
  sessionId: string;
  visitId: string;
  alertId: string;
  exportId: string;
  importId: string;
  selfieId: string;
  visitPhotoId: string;
  password: string;
  deviceId: string;
  clientSessionId: string;
  clientVisitId: string;
  marks: string[];
}

async function buildCompany(tag: 'Zulu' | 'Bravo', phonePrefix: string): Promise<Company> {
  const low = tag.toLowerCase();
  const s = await signup(`${tag} Traders`, `${low}.boss@example.com`, `${phonePrefix}0000`);
  const admin = as(bearer(s.token));
  const loginCode = ok(await admin.get('/admin/account')).loginCode as string;
  const password = tag === 'Zulu' ? 'zulupass123' : 'bravopass123';
  const managerEmail = `${low}.manager@example.com`;
  const managerId = ok(await admin.post('/admin/users').set('X-Idempotency-Key', 'same-key-user').send({ name: `${tag} Manager`, email: managerEmail, password: PW, role: 'MANAGER' })).id;
  const adminId = ok(await admin.post('/admin/users').send({ name: `${tag} Admin`, email: `${low}.admin@example.com`, password: PW, role: 'ADMIN' })).id;
  const mk = async (code: string, n: number) => ok(await admin.post('/admin/employees').set('X-Idempotency-Key', 'same-key-' + code).send({ employeeCode: code, name: `${tag} Worker ${'ABC'[n - 1]}`, phone: `${phonePrefix}000${n}`, password, managerId, team: `${tag} Team` })).id as string;
  const emp1 = await mk('E001', 1);
  const emp2 = await mk('E002', 2);
  ok(await admin.put('/admin/settings').send({ selfieRequiredOnPunchIn: false }));
  const clientId = ok(await admin.post('/admin/clients').set('X-Idempotency-Key', 'same-key-client').send({ name: `${tag} Client`, lat: 28.6315, lng: 77.2167, address: `${tag} Street` })).id;
  const businessId = ok(await admin.post('/admin/businesses').send({ name: `${tag} Shop`, mobile: `${phonePrefix}0009`, city: `${tag}City`, address: `${tag} Market` })).id;
  const geofenceId = ok(await admin.post('/admin/geofences').send({ name: `${tag} Office`, type: 'OFFICE', shapeType: 'CIRCLE', geometry: { lat: 28.6315, lng: 77.2167, radiusM: 500 } })).id;
  ok(await admin.post('/admin/app-versions').set('X-Idempotency-Key', 'same-key-ver').send({ versionCode: 5, versionName: `${tag}-5`, downloadUrl: `https://example.com/${low}.apk`, sha256: 'a'.repeat(64), minSupportedCode: 1, forceUpdate: false }));

  const deviceId = `${low}-phone-1`;
  const login = await employeeLogin(`${loginCode}-E001`, password, deviceId);
  const e1Refresh = ok(login.res).refreshToken;
  const e = as(login.headers);
  ok(await e.post('/mobile/consent').send({ consentVersion: '1' }));
  ok(await e.patch('/mobile/fcm-token').send({ fcmToken: `${low}-fcm-token-0001` }));
  const clientSessionId = `${low}-session-0001`;
  const sessionId = ok(await e.post('/mobile/attendance/punch-in').field('clientSessionId', clientSessionId).field('lat', '28.6315').field('lng', '77.2167').field('accuracyM', '8').field('recordedAt', String(Date.now())).attach('selfie', PHOTO, 's.jpg')).session.id;
  const now = Date.now();
  ok(await e.post('/mobile/locations/batch').send({ sessionId, points: [0, 1, 2].map((i) => ({ clientPointId: `${low}-point-000${i}`, lat: 28.6315 + i * 0.0001, lng: 77.2167, accuracyM: 8, recordedAt: now - (3 - i) * 1000 })) }));
  ok(await e.post('/mobile/events/batch').send({ events: [{ clientEventId: `${low}-event-0001`, sessionId, type: 'GPS_OFF', occurredAt: Date.now() }] }));
  const clientVisitId = `${low}-visit-00001`;
  const visit = ok(await e.post('/mobile/visits/start').field('clientVisitId', clientVisitId).field('sessionId', sessionId).field('businessId', businessId).field('purpose', 'NEW_LEAD').field('lat', '28.6315').field('lng', '77.2167').field('recordedAt', String(Date.now())).field('note', `${tag} secret note`).attach('photo', PHOTO, 'v.jpg')).visit;

  const imp = ok(await admin.post('/admin/businesses/import').attach('file', await xlsx([['Business Name', 'Mobile'], [`${tag} Imported`, `${phonePrefix}0008`]]), `${low}-list.xlsx`));
  const alerts = ok(await admin.get('/admin/alerts'));
  const exp = await db.exec("INSERT INTO report_exports (company_id, user_id, report, format, params, file_name, status, content, row_count, expires_at) VALUES (?,?,'daily','csv','{}',?,'READY',?,1,NOW(3) + INTERVAL 1 DAY)", [s.companyId, Number(s.userId), `${low}-export.csv`, Buffer.from(`${tag} export content`)]);
  const session = await db.one<{ punch_in_selfie_id: string }>('SELECT punch_in_selfie_id FROM work_sessions WHERE id = ?', [Number(sessionId)]);
  const v = await db.one<{ photo_ids: unknown }>('SELECT photo_ids FROM visits WHERE id = ?', [Number(visit.id)]);
  const photos = typeof v!.photo_ids === 'string' ? (JSON.parse(v!.photo_ids) as string[]) : (v!.photo_ids as string[]);
  const managerToken = ok(await call('post', '/auth/admin/login', { 'X-Forwarded-For': newIp() }).send({ email: managerEmail, password: PW })).accessToken;
  return {
    ...s, loginCode, admin, managerId, managerEmail, managerToken, adminId, emp1, emp2, e1: login.headers, e1Refresh, clientId, businessId, geofenceId, sessionId,
    visitId: visit.id, alertId: alerts[0].id, exportId: String(exp.insertId), importId: imp.id, selfieId: session!.punch_in_selfie_id, visitPhotoId: photos[0], password, deviceId, clientSessionId, clientVisitId,
    // Anything of this company that must never show up for another one.
    marks: [tag, low, `${phonePrefix}000`, loginCode + '-', `fieldtrack/${s.companyId}/`],
  };
}

/** Every row that belongs to a company, in every table that has a company_id column. */
async function snapshot(companyId: number) {
  const tables = await db.q<{ t: string }>("SELECT TABLE_NAME AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'company_id' ORDER BY TABLE_NAME");
  const out: Record<string, string[]> = {};
  for (const { t } of [...tables, { t: 'companies' }]) {
    const rows = await db.q(`SELECT * FROM \`${t}\` WHERE ${t === 'companies' ? 'id' : 'company_id'} = ?`, [companyId]);
    out[t] = rows.map((r) => JSON.stringify(r)).sort();
  }
  return out;
}

/** Waits for background jobs (route processing, imports) to finish writing. */
async function settle(companyId: number) {
  let prev = JSON.stringify(await snapshot(companyId));
  for (let i = 0; i < 20; i++) {
    await sleep(2500);
    const next = JSON.stringify(await snapshot(companyId));
    if (next === prev) return;
    prev = next;
  }
  throw new Error('data never settled');
}

async function textOf(r: Res): Promise<string> {
  if (Buffer.isBuffer(r.body) && String(r.headers['content-type']).includes('spreadsheetml')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body);
    return wb.worksheets.map((w) => JSON.stringify(w.getSheetValues())).join('');
  }
  return Buffer.isBuffer(r.body) ? r.body.toString('utf8') : JSON.stringify(r.body ?? '') + (r.text ?? '');
}

let A: Company;
let B: Company;

/** A database from before multi-company support, with a company in it, to be started with the new code. */
async function oldDatabase() {
  const conn = await mysql.createConnection({ host: DB.host, port: DB.port, user: DB.user, password: DB.password, database: DB.database, ssl: DB.ssl ? { rejectUnauthorized: false } : undefined });
  await conn.query('CREATE TABLE schema_migrations (version VARCHAR(100) PRIMARY KEY, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))');
  for (const file of fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql') && f < '006').sort()) {
    const sql = fs.readFileSync(path.join(migrationsDir(), file), 'utf8').split('{{PARTITIONS}}').join(initialPartitions());
    for (const stmt of splitStatements(sql)) await conn.query(stmt);
    await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [file.replace(/\.sql$/, '')]);
  }
  await conn.query("INSERT INTO companies (id, name) VALUES (1, 'Old Legacy Co')");
  await conn.query("INSERT INTO users (company_id, name, email, password_hash, role) VALUES (1, 'Old Admin', 'admin@test.local', ?, 'SUPER_ADMIN')", [await new ScryptHasher().hash('admin-pass-1')]);
  await conn.end();
}

beforeAll(async () => {
  await resetDatabase();
  await oldDatabase();
  ctx = await boot({ SIGNUP_LIMIT_PER_HOUR: '1000' });
  db = ctx.app.get(DbService);
  ctx.app.get(FileService).useStore(new MemoryStore());
  const push = ctx.app.get(NotificationsService);
  push.setSender({ send: async (token) => void pushes.push(token) });
  Object.assign(push, { enabled: true });
  A = await buildCompany('Zulu', '911111');
  B = await buildCompany('Bravo', '822222');
  await settle(A.companyId);
}, 120000);

afterAll(async () => {
  await ctx.close();
});

describe('upgrading an existing installation', () => {
  it('keeps the old company without an end date and its employee codes unchanged', async () => {
    expect(await db.one('SELECT access, login_code, access_ends_at, seats FROM companies WHERE id = 1')).toEqual({ access: 'COMPLIMENTARY', login_code: null, access_ends_at: null, seats: null });
    const l = await employeeLogin('E001', PW, 'legacy-phone-1');
    expect(ok(l.res).employee.employeeCode).toBe('E001');
    expect(ok(await as(l.headers).get('/mobile/me')).employeeCode).toBe('E001');
  });

  it('an old-style code with a dash still works, and cannot take another company\'s prefix', async () => {
    const admin = as(bearer(ok(await call('post', '/auth/admin/login').send({ email: 'admin@test.local', password: 'admin-pass-1' })).accessToken));
    ok(await admin.post('/admin/employees').send({ employeeCode: 'OLD-7', name: 'Old Dash', phone: '9000000007', password: 'legacy123x' }));
    expect((await employeeLogin('OLD-7', 'legacy123x', 'legacy-phone-7')).res.status).toBe(200);
    const clash = await admin.post('/admin/employees').send({ employeeCode: `${A.loginCode}-E9`, name: 'Sneaky One', phone: '9000000008', password: 'legacy123x' });
    expect(clash.status).toBe(400);
    const csv = `employeeCode,name,phone,password\n${A.loginCode}-E8,Sneaky Two,9000000009,legacy123x\n`;
    expect(ok(await admin.post('/admin/employees/import').attach('file', Buffer.from(csv), 'e.csv')).created).toBe(0);
  });

  it('a mistyped company prefix is not written into any company\'s audit log', async () => {
    await employeeLogin('QQQQ-E001', 'whatever1', 'x-phone');
    expect((await db.q('SELECT company_id FROM audit_logs WHERE entity_id = ?', ['QQQQ-E001'])).map((r) => r.company_id)).toEqual([null]);
  });
});

describe('employee sign-in codes', () => {
  it('the same employee code in two companies signs in to the right one', async () => {
    for (const [c, other] of [[A, B], [B, A]]) {
      const me = ok(await as(c.e1).get('/mobile/me'));
      expect(me.id).toBe(c.emp1);
      expect(me.employeeCode).toBe(`${c.loginCode}-E001`);
      // Right code, the other company's password.
      expect((await employeeLogin(`${c.loginCode}-E001`, other.password, 'z-phone')).res.status).toBe(401);
    }
    // The plain code belongs to the old company only.
    expect((await employeeLogin('E001', A.password, 'z-phone')).res.status).toBe(401);
    expect((await employeeLogin(`${A.loginCode}-E001`, PW, 'z-phone')).res.status).toBe(401);
  });

  it('there is no way to pick the company by id', async () => {
    const r = await call('post', '/auth/employee/login').send({ ...loginBody('E001', A.password, 'z-phone'), companyId: String(A.companyId) });
    expect(r.status).toBe(400);
  });
});

// ───────────────────────────── the attack sweep ─────────────────────────────

describe('company B attacking company A', () => {
  type Who = 'admin' | 'manager' | 'employee';
  interface Attack {
    url: string;
    who?: Who[];
    body?: object;
    fields?: Record<string, string>;
    file?: [string, Buffer, string];
    headers?: Record<string, string>;
    /** Must answer with this status, when a refusal is the only right answer. */
    status?: number | number[];
    /** Text the caller typed that the answer is expected to repeat back. */
    echo?: string;
    /** Extra check on the answer's data. */
    data?: object;
  }

  async function attacks(): Promise<Record<string, Attack[]>> {
    const e = A.emp1;
    const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const now = () => String(Date.now());
    const geo = { lat: '28.6315', lng: '77.2167' };
    const key = (k: string) => encodeURIComponent(k);
    const q = `employeeId=${e}&team=Zulu%20Team`;
    const visitQs = [`employeeId=${e}`, `clientId=${A.clientId}`, `businessId=${A.businessId}`, 'search=Zulu', 'team=Zulu%20Team', `employeeId=${e}&includeOld=true&page=1`];
    const csv = `employeeCode,name,phone,password,managerEmail\nE900,Stolen Person,8222220900,bravo12345,${A.managerEmail}\n`;
    return {
      'POST /admin/notifications/notice': [
        { url: '/admin/notifications/notice', body: { title: 'Attack', message: 'hello', employeeIds: [A.emp1, A.emp2] }, data: { sent: 0, targeted: 0 } },
        { url: '/admin/notifications/notice', body: { title: 'Own', message: 'hello' } },
      ],
      'GET /admin/account': [{ url: `/admin/account?companyId=${A.companyId}` }],
      'GET /admin/employees': [{ url: '/admin/employees' }, { url: `/admin/employees?managerId=${A.managerId}` }, { url: '/admin/employees?search=Zulu' }, { url: '/admin/employees?team=Zulu%20Team&page=1' }],
      'POST /admin/employees': [
        { url: '/admin/employees', who: ['admin'], body: { employeeCode: 'E901', name: 'Borrowed Boss', phone: '8222220901', password: 'bravo12345', managerId: A.managerId }, status: 400 },
        { url: '/admin/employees', who: ['admin'], body: { employeeCode: 'E902', name: 'Plant Person', phone: '8222220902', password: 'bravo12345', companyId: A.companyId }, status: 400 },
      ],
      'POST /admin/employees/import': [{ url: '/admin/employees/import', who: ['admin'], file: ['file', Buffer.from(csv), 'e.csv'] }],
      'GET /admin/employees/:id': [{ url: `/admin/employees/${e}`, status: 404 }],
      'PATCH /admin/employees/:id': [
        { url: `/admin/employees/${e}`, who: ['admin'], body: { name: 'Hacked Name', status: 'SUSPENDED' }, status: 404 },
        { url: `/admin/employees/${B.emp2}`, who: ['admin'], body: { managerId: A.managerId }, status: 400 },
        { url: `/admin/employees/${B.emp2}`, who: ['admin'], body: { managerId: A.userId }, status: 400 },
      ],
      'DELETE /admin/employees/:id': [{ url: `/admin/employees/${e}`, who: ['admin'], status: 404 }],
      'POST /admin/employees/:id/reset-password': [{ url: `/admin/employees/${e}/reset-password`, who: ['admin'], body: { password: 'hacked1234' }, status: 404 }],
      'POST /admin/employees/:id/reset-device': [{ url: `/admin/employees/${e}/reset-device`, who: ['admin'], status: 404 }],
      'POST /admin/employees/:id/locate-now': [{ url: `/admin/employees/${e}/locate-now`, status: 404 }],
      'GET /admin/employees/:id/sessions': [{ url: `/admin/employees/${e}/sessions`, status: 404 }],
      'GET /admin/sessions/:id': [{ url: `/admin/sessions/${A.sessionId}`, status: 404 }],
      'GET /admin/sessions/:id/route': [{ url: `/admin/sessions/${A.sessionId}/route`, status: 404 }, { url: `/admin/sessions/${A.sessionId}/route?simplify=false`, status: 404 }],
      'GET /admin/sessions/:id/timeline': [{ url: `/admin/sessions/${A.sessionId}/timeline`, status: 404 }],
      'POST /admin/sessions/:id/force-close': [{ url: `/admin/sessions/${A.sessionId}/force-close`, status: 404 }],
      'GET /admin/settings': [{ url: `/admin/settings?companyId=${A.companyId}` }],
      'GET /admin/settings/map': [{ url: '/admin/settings/map' }],
      'PUT /admin/settings': [{ url: '/admin/settings', who: ['admin'], body: { companyId: A.companyId, noSignalMinutes: 20 }, status: 400 }, { url: '/admin/settings', who: ['admin'], body: { noSignalMinutes: 25 } }],
      'GET /admin/clients': [{ url: '/admin/clients' }, { url: '/admin/clients?search=Zulu' }, { url: '/admin/clients?minLat=-90&maxLat=90&minLng=-180&maxLng=180' }],
      'POST /admin/clients': [{ url: '/admin/clients', headers: { 'X-Idempotency-Key': 'same-key-client' }, body: { name: 'Own Client', lat: 1, lng: 1 } }],
      'PATCH /admin/clients/:id': [{ url: `/admin/clients/${A.clientId}`, body: { name: 'Hacked Client' }, status: 404 }],
      'DELETE /admin/clients/:id': [{ url: `/admin/clients/${A.clientId}`, who: ['admin'], status: 404 }],
      'POST /admin/clients/:id/verify': [{ url: `/admin/clients/${A.clientId}/verify`, status: 404 }],
      'GET /admin/businesses': [{ url: '/admin/businesses' }, { url: '/admin/businesses?search=Zulu' }, { url: '/admin/businesses?city=ZuluCity&page=1' }],
      'GET /admin/businesses/summary': [{ url: '/admin/businesses/summary' }],
      'GET /admin/businesses/template.xlsx': [{ url: '/admin/businesses/template.xlsx' }],
      'GET /admin/businesses/export.xlsx': [{ url: '/admin/businesses/export.xlsx' }],
      'POST /admin/businesses/import': [{ url: '/admin/businesses/import', who: ['admin'], file: ['file', await xlsx([['Business Name', 'Mobile'], ['Own Imported', '9111110012']]), 'own.xlsx'] }],
      'GET /admin/businesses/imports': [{ url: '/admin/businesses/imports' }],
      'GET /admin/businesses/imports/:id': [{ url: `/admin/businesses/imports/${A.importId}`, status: 404 }],
      'POST /admin/businesses': [{ url: '/admin/businesses', who: ['admin'], body: { name: 'Own Twin', mobile: '9111110010' } }],
      'PATCH /admin/businesses/:id': [{ url: `/admin/businesses/${A.businessId}`, body: { name: 'Hacked Shop', isActive: false }, status: 404 }],
      'GET /admin/visits': [{ url: '/admin/visits' }, ...visitQs.map((s) => ({ url: `/admin/visits?${s}` }))],
      'GET /admin/visits/export.xlsx': [{ url: '/admin/visits/export.xlsx' }, ...visitQs.map((s) => ({ url: `/admin/visits/export.xlsx?${s}` }))],
      'GET /admin/alerts': [{ url: '/admin/alerts' }, { url: `/admin/alerts?employeeId=${e}` }, { url: `/admin/alerts?employeeId=${e}&page=1` }],
      'PATCH /admin/alerts/:id': [{ url: `/admin/alerts/${A.alertId}`, body: { status: 'RESOLVED', note: 'hacked' }, status: 404 }],
      'GET /admin/users': [{ url: '/admin/users', who: ['admin'] }, { url: '/admin/users?role=MANAGER&page=1', who: ['admin'] }],
      'POST /admin/users': [{ url: '/admin/users', who: ['admin'], headers: { 'X-Idempotency-Key': 'same-key-user' }, body: { name: 'Own User', email: 'own.extra@example.com', password: PW, role: 'ADMIN' } }],
      'PATCH /admin/users/:id': [A.userId, A.adminId, A.managerId].map((id) => ({ url: `/admin/users/${id}`, who: ['admin'] as Who[], body: { password: 'hacked1234', status: 'DISABLED' }, status: 404 })),
      'GET /admin/geofences': [{ url: '/admin/geofences' }],
      'POST /admin/geofences': [{ url: '/admin/geofences', who: ['admin'], body: { name: 'Own Zone', type: 'ZONE', shapeType: 'CIRCLE', geometry: { lat: 1, lng: 1, radiusM: 100 } } }],
      'PATCH /admin/geofences/:id': [{ url: `/admin/geofences/${A.geofenceId}`, who: ['admin'], body: { name: 'Hacked Zone', active: false }, status: 404 }],
      'DELETE /admin/geofences/:id': [{ url: `/admin/geofences/${A.geofenceId}`, who: ['admin'], status: 404 }],
      'GET /admin/audit-logs': [{ url: '/admin/audit-logs', who: ['admin'] }, { url: `/admin/audit-logs?entity=employee&entityId=${e}`, who: ['admin'] }, { url: '/admin/audit-logs?limit=100&page=1', who: ['admin'] }],
      'GET /admin/live': [{ url: '/admin/live' }],
      'GET /admin/dashboard/summary': [{ url: '/admin/dashboard/summary' }, { url: `/admin/dashboard/summary?date=${today}` }],
      'GET /admin/files/:key': [A.selfieId, A.visitPhotoId, `fieldtrack/${B.companyId}/../${A.companyId}/selfies/1`, `fieldtrack/${B.companyId}/${A.selfieId}`, encodeURIComponent(A.selfieId)].map((k) => ({ url: `/admin/files/${key(k)}`, status: 404 })),
      'GET /admin/app-versions': [{ url: '/admin/app-versions', who: ['admin'] }],
      'POST /admin/app-versions': [{ url: '/admin/app-versions', who: ['admin'], headers: { 'X-Idempotency-Key': 'same-key-ver' }, body: { versionCode: 9, versionName: 'own-9', downloadUrl: 'https://example.com/own.apk', sha256: 'b'.repeat(64), minSupportedCode: 1, forceUpdate: false } }],
      'GET /admin/analytics/:page': ANALYTICS_PAGES.flatMap((p) => [{ url: `/admin/analytics/${p}` }, { url: `/admin/analytics/${p}?${q}` }]),
      'GET /admin/attendance': [{ url: '/admin/attendance' }, { url: '/admin/attendance?team=Zulu%20Team' }],
      'GET /admin/reports/:type': ['daily', 'attendance', 'distance', 'visits'].flatMap((t) => [{ url: `/admin/reports/${t}` }, { url: `/admin/reports/${t}?${q}` }]),
      'GET /admin/reports/:type/export': ['daily', 'attendance', 'distance', 'visits'].flatMap((t) => ['csv', 'xlsx'].map((f) => ({ url: `/admin/reports/${t}/export?format=${f}&${q}` }))),
      'GET /admin/exports/:id': [{ url: `/admin/exports/${A.exportId}`, status: 404 }],
      'GET /admin/exports/:id/download': [{ url: `/admin/exports/${A.exportId}/download`, status: 404 }],
      'GET /admin/me/notifications': [{ url: `/admin/me/notifications?userId=${A.userId}` }],
      'PUT /admin/me/notifications': [{ url: '/admin/me/notifications', body: { email: false } }, { url: '/admin/me/notifications', body: { email: false, userId: A.userId }, status: 400 }],

      'GET /mobile/me': [{ url: '/mobile/me' }],
      'GET /mobile/config': [{ url: '/mobile/config' }],
      'POST /mobile/consent': [{ url: '/mobile/consent', body: { consentVersion: '1' } }],
      'PATCH /mobile/fcm-token': [{ url: '/mobile/fcm-token', body: { fcmToken: 'bravo-new-token-0002' } }],
      'GET /mobile/attendance/today': [{ url: '/mobile/attendance/today' }],
      'GET /mobile/attendance/history': [{ url: '/mobile/attendance/history' }],
      'GET /mobile/clients': [{ url: '/mobile/clients?lat=28.6315&lng=77.2167&radiusM=5000' }],
      'GET /mobile/app-version/latest': [{ url: '/mobile/app-version/latest' }],
      'GET /mobile/businesses': [{ url: '/mobile/businesses' }, { url: '/mobile/businesses?search=Zulu' }, { url: '/mobile/businesses?search=911111' }],
      'POST /mobile/businesses': [{ url: '/mobile/businesses', fields: { name: 'Own App Shop', mobile: '9111110011', sameAsName: 'true', ...geo } }],
      'GET /mobile/visits': [{ url: '/mobile/visits' }, { url: `/mobile/visits?sessionId=${A.sessionId}` }],
      'GET /mobile/visits/current': [{ url: '/mobile/visits/current' }],
      'POST /mobile/visits/:id/end': [{ url: `/mobile/visits/${A.visitId}/end`, body: { result: 'SHOP_CLOSED', remarks: 'hacked' }, status: 404 }],
      'POST /mobile/visits/:id/check-out': [{ url: `/mobile/visits/${A.visitId}/check-out`, fields: { outcome: 'ORDER_TAKEN' }, status: [400, 404] }],
      'POST /mobile/visits/start': [
        { url: '/mobile/visits/start', fields: { clientVisitId: 'bravo-attack-0001', sessionId: A.sessionId, businessId: B.businessId, purpose: 'NEW_LEAD', ...geo, recordedAt: now() }, file: ['photo', PHOTO, 'p.jpg'], status: 409 },
        // Company A's own request ids must not return company A's visit.
        { url: '/mobile/visits/start', fields: { clientVisitId: A.clientVisitId, sessionId: A.sessionId, businessId: A.businessId, purpose: 'NEW_LEAD', ...geo, recordedAt: now() }, file: ['photo', PHOTO, 'p.jpg'] },
      ],
      'POST /mobile/visits/check-in': [{ url: '/mobile/visits/check-in', fields: { clientVisitId: 'bravo-attack-0002', sessionId: A.sessionId, clientId: A.clientId, ...geo, recordedAt: now() }, status: 409 }],
      'POST /mobile/attendance/punch-in': [{ url: '/mobile/attendance/punch-in', fields: { clientSessionId: A.clientSessionId, ...geo, recordedAt: now() } }],
      'POST /mobile/attendance/punch-out': [{ url: '/mobile/attendance/punch-out', fields: { sessionId: A.sessionId }, status: 404 }],
      'POST /mobile/locations/batch': [{ url: '/mobile/locations/batch', body: { sessionId: A.sessionId, points: [{ clientPointId: 'bravo-attack-point', lat: 1, lng: 1, recordedAt: Date.now() }] }, status: 409 }],
      'POST /mobile/events/batch': [{ url: '/mobile/events/batch', body: { events: [{ clientEventId: 'bravo-attack-event', sessionId: A.sessionId, type: 'GPS_ON', occurredAt: Date.now() }, { clientEventId: 'zulu-event-0001', type: 'GPS_ON', occurredAt: Date.now() }] }, echo: 'zulu-event-0001' }],
      'POST /mobile/heartbeat': [{ url: '/mobile/heartbeat', body: { sessionId: A.sessionId, deviceState: { locationEnabled: true, backgroundLocationGranted: true } } }],
    };
  }

  it('the sweep has an attack for every signed-in company route', async () => {
    const routes = companyRoutes();
    expect(Object.keys(await attacks()).sort()).toEqual(routes.map((r) => r.key).sort());
    for (const r of routes) expect([r.key, r.roles.length > 0]).toEqual([r.key, true]);
  });

  it('nothing of company A is returned or changed, whoever in B asks', async () => {
    const routes = new Map(companyRoutes().map((r) => [r.key, r]));
    const plan = await attacks();
    const before = await snapshot(A.companyId);
    pushes.length = 0;
    const problems: string[] = [];
    let sent = 0;
    for (const [key, list] of Object.entries(plan)) {
      const route = routes.get(key)!;
      for (const atk of list) {
        const whos: Who[] = route.roles.includes('EMPLOYEE') ? ['employee'] : atk.who ?? (route.roles.includes('MANAGER') ? ['admin', 'manager'] : ['admin']);
        for (const who of whos) {
          const headers = { ...(who === 'employee' ? B.e1 : bearer(who === 'admin' ? B.token : B.managerToken)), ...atk.headers };
          let req: request.Test = call(route.method, atk.url, headers).buffer(true);
          if (atk.fields) for (const [k, v] of Object.entries(atk.fields)) req = req.field(k, v);
          if (atk.file) req = req.attach(atk.file[0], atk.file[1], atk.file[2]);
          if (atk.body) req = req.send(atk.body);
          if (/\.xlsx|format=xlsx/.test(atk.url)) req = req.parse(binary);
          const res = await req;
          sent++;
          const label = `${who} ${route.method.toUpperCase()} ${atk.url} -> ${res.status}`;
          const raw = await textOf(res);
          const text = atk.echo ? raw.split(atk.echo).join('') : raw;
          if (atk.data && !(who === 'manager' && res.status === 403)) expect([label, res.body.data]).toEqual([label, atk.data]);
          const leaked = A.marks.filter((m) => text.includes(m));
          if (leaked.length) problems.push(`${label} leaked ${leaked.join(',')}: ${text.slice(0, 400)}`);
          if (res.status >= 500 && res.body?.error?.code !== 'STORAGE_UNAVAILABLE') problems.push(`${label} server error`);
          if (res.status === 429) problems.push(`${label} rate limited, so not really tested`);
          const want = atk.status === undefined ? null : ([] as number[]).concat(atk.status);
          // A manager is refused before anything is looked up on admin-only routes.
          if (want && !want.includes(res.status) && !(res.status === 403 && who === 'manager')) problems.push(`${label} expected ${want.join('/')}: ${text.slice(0, 300)}`);
        }
      }
    }
    await sleep(5000);
    expect(problems).toEqual([]);
    expect(sent).toBeGreaterThan(200);
    expect(await snapshot(A.companyId)).toEqual(before);
    // B's own phones were messaged, none of A's.
    expect(pushes.length).toBeGreaterThan(0);
    expect(pushes.filter((t) => t.startsWith('zulu'))).toEqual([]);
    process.stdout.write(`sweep: ${routes.size} routes, ${sent} requests\n`);
  }, 180000);

  it('no row of company B points at anything of company A', async () => {
    const tables = await db.q<{ t: string; c: string }>(
      "SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('employee_id','manager_id','client_id','business_id','session_id','visit_id','user_id','matched_client_id','matched_visit_id','created_by_employee_id','created_by_user_id','acknowledged_by')",
    );
    const owner: Record<string, string> = { employee_id: 'employees', created_by_employee_id: 'employees', manager_id: 'users', user_id: 'users', created_by_user_id: 'users', acknowledged_by: 'users', client_id: 'clients', matched_client_id: 'clients', business_id: 'businesses', session_id: 'work_sessions', visit_id: 'visits', matched_visit_id: 'visits' };
    let checked = 0;
    for (const { t, c } of tables) {
      if (!(await db.one("SELECT 1 AS x FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'company_id'", [t]))) continue;
      const bad = await db.q(`SELECT x.company_id FROM \`${t}\` x JOIN \`${owner[c]}\` o ON o.id = x.\`${c}\` WHERE x.company_id <> o.company_id`);
      expect([t, c, bad.length]).toEqual([t, c, 0]);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('a refresh token of A does not work from a phone of B', async () => {
    const r = await call('post', '/auth/refresh', { 'X-Device-Id': B.deviceId }).send({ refreshToken: A.e1Refresh, deviceId: B.deviceId });
    expect(r.body.error.code).toBe('DEVICE_NOT_BOUND');
  });
});

describe('live updates', () => {
  const open = (token: string) =>
    new Promise<{ ws: WebSocket; got: string[]; closed: () => number | null }>((resolve, reject) => {
      const ws = new WebSocket(`ws://${ctx.url}/ws?token=${token}`);
      const got: string[] = [];
      let code: number | null = null;
      ws.on('message', (m) => got.push(String(m)));
      ws.on('close', (c) => (code = c));
      ws.on('open', () => resolve({ ws, got, closed: () => code }));
      ws.on('error', reject);
    });

  it('events of one company never reach another', async () => {
    const a = await open(A.token);
    const b = await open(B.token);
    const bm = await open(B.managerToken);
    const login = await employeeLogin(`${A.loginCode}-E001`, A.password, A.deviceId);
    ok(login.res);
    ok(await as(login.headers).post('/mobile/events/batch').send({ events: [{ clientEventId: 'zulu-live-0001', sessionId: A.sessionId, type: 'LOW_BATTERY', occurredAt: Date.now() }, { clientEventId: 'zulu-live-0002', sessionId: A.sessionId, type: 'PERMISSION_REVOKED', occurredAt: Date.now() }] }));
    await sleep(800);
    expect(a.got.length).toBeGreaterThan(1);
    expect(b.got).toHaveLength(1);
    expect(bm.got).toHaveLength(1);
    a.ws.close();
    b.ws.close();
    bm.ws.close();
  });

  it('a phone token cannot open the live feed', async () => {
    await expect(open(A.e1.Authorization.slice(7))).rejects.toBeTruthy();
  });

  it('closes open connections and refuses new ones once a company may not use the product', async () => {
    const c = await signup('Socket Co', 'socket@example.com', '9555555555');
    const s = await open(c.token);
    await db.exec('UPDATE companies SET access_ends_at = NOW(3) - INTERVAL 1 MINUTE WHERE id = ?', [c.companyId]);
    ctx.app.get(CompanyAccessService).invalidate(c.companyId);
    await ctx.app.get(WsHub).dropBlocked();
    await sleep(300);
    expect(s.closed()).toBe(4402);
    await expect(open(c.token)).rejects.toBeTruthy();
  });
});
