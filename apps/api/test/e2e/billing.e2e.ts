import { JwtService } from '@nestjs/jwt';
import { DbService } from '../../src/db/db.service';
import { CompanyAccessService } from '../../src/tenancy/company-access.service';
import { Migrator } from '../../src/db/migrator';
import { monthBound } from '../../src/db/partitions';
import { RulesService } from '../../src/tracking/rules.service';
import { addMonths } from '../../src/tenancy/platform';
import { CONSENT_TEXT } from '../../src/tenancy/signup';
import { boot, Ctx, resetDatabase } from './helpers';

const API = '/api/v1';
const PA = { email: 'owner@platform.local', password: 'Platform-pass-123' };
const DAY = 86400000;
const PASSWORD = 'Str0ng-pass-77';
const ENV = { PLATFORM_ADMIN_EMAIL: PA.email, PLATFORM_ADMIN_PASSWORD: PA.password, SIGNUP_LIMIT_PER_HOUR: '1000' };

let ctx: Ctx;
let db: DbService;

const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });
let ip = 0;
let phoneNo = 0;
const nextPhone = () => `97${String(10000000 + ++phoneNo)}`;
/** A fresh client address, so per-address limits in one test do not leak into another. */
const nextIp = () => `10.1.${Math.floor(++ip / 250)}.${ip % 250}`;

const signupBody = (over: Record<string, unknown> = {}) => ({ companyName: 'Acme Traders', name: 'Asha Owner', email: `asha${++ip}@acme.test`, phone: nextPhone(), password: PASSWORD, ...over });
const signup = (body: Record<string, unknown>) => ctx.http.post(API + '/public/signup').set('X-Forwarded-For', nextIp()).send(body);

const paLogin = (password = PA.password, email = PA.email) => ctx.http.post(API + '/platform/auth/login').set('X-Forwarded-For', nextIp()).send({ email, password });
let pa = '';
const plat = {
  get: (p: string) => ctx.http.get(API + '/platform' + p).set(bearer(pa)),
  post: (p: string, body: object = {}) => ctx.http.post(API + '/platform' + p).set(bearer(pa)).send(body),
  patch: (p: string, body: object) => ctx.http.patch(API + '/platform' + p).set(bearer(pa)).send(body),
};

const adm = (t: string) => ({
  get: (p: string) => ctx.http.get(API + '/admin' + p).set(bearer(t)),
  post: (p: string, body: object = {}) => ctx.http.post(API + '/admin' + p).set(bearer(t)).send(body),
  patch: (p: string, body: object) => ctx.http.patch(API + '/admin' + p).set(bearer(t)).send(body),
  del: (p: string) => ctx.http.delete(API + '/admin' + p).set(bearer(t)),
});

interface Co {
  id: number;
  token: string;
  email: string;
  phone: string;
  cookie: string;
  loginCode: string;
}
async function newCompany(): Promise<Co> {
  const body = signupBody();
  const r = await signup(body);
  expect(r.status).toBe(200);
  const token = r.body.data.accessToken as string;
  const a = await adm(token).get('/account');
  return { id: Number(r.body.data.user.companyId), token, phone: body.phone, email: body.email, cookie: String(r.headers['set-cookie']).split(';')[0], loginCode: a.body.data.loginCode };
}

let empNo = 0;
const employee = (over: Record<string, unknown> = {}) => {
  empNo++;
  return { employeeCode: `E${String(empNo).padStart(3, '0')}`, name: 'Field Person', phone: `98${String(10000000 + empNo)}`, password: 'test1234', ...over };
};
const addEmployee = (co: Co, over: Record<string, unknown> = {}) => adm(co.token).post('/employees', employee(over));
const empLogin = (code: string, deviceId = 'dev-' + code) =>
  ctx.http.post(API + '/auth/employee/login').set('X-Forwarded-For', nextIp()).send({ employeeCode: code, password: 'test1234', device: { deviceId, model: 'Pixel 8' } });

async function setAccess(companyId: number, endsAt: Date) {
  await db.exec('UPDATE companies SET access_ends_at = ? WHERE id = ?', [endsAt, companyId]);
  ctx.app.get(CompanyAccessService).invalidate(companyId);
}
const companyRow = async (id: number) => (await plat.get('/companies')).body.data.find((c: { id: string }) => c.id === String(id));

beforeAll(async () => {
  await resetDatabase();
  ctx = await boot(ENV);
  db = ctx.app.get(DbService);
  pa = (await paLogin()).body.data.accessToken;
});

afterAll(async () => {
  await ctx.close();
});

describe('sign-up', () => {
  it('creates a 3-day trial and signs in', async () => {
    const before = Date.now();
    const co = await newCompany();
    const a = (await adm(co.token).get('/account')).body.data;
    expect(a).toMatchObject({ access: 'TRIAL', state: 'OK', daysLeft: 3, seats: null, activeEmployees: 0, pricePerUser: 199 });
    expect(a.loginCode).toMatch(/^[A-Z]{4}$/);
    const ends = new Date(a.accessEndsAt).getTime();
    expect(ends).toBeGreaterThanOrEqual(before + 3 * DAY - 1000);
    expect(ends).toBeLessThanOrEqual(Date.now() + 3 * DAY + 1000);
    expect(co.cookie).toMatch(/^ft_rt=/);
  });

  it('validates every field', async () => {
    const r = await signup({});
    expect(r.status).toBe(400);
    expect(new Set(r.body.error.details.map((d: { field: string }) => d.field))).toEqual(new Set(['companyName', 'name', 'email', 'phone', 'password']));
    for (const [field, value] of [['email', 'nope'], ['phone', '12345'], ['name', '<b>'], ['companyName', 'a'], ['companyName', '  <> '], ['password', 'x'.repeat(65)]]) {
      const bad = await signup(signupBody({ [field]: value }));
      expect([field, bad.status]).toEqual([field, 400]);
    }
  });

  it('refuses weak passwords', async () => {
    for (const password of ['short', 'aaaaaaaa', 'abcdefgh', '12345678', '9876543210']) {
      const r = await signup(signupBody({ password, phone: '9876543210' }));
      expect([password, r.status, r.body.error?.code]).toEqual([password, 400, 'VALIDATION_FAILED']);
    }
  });

  it('refuses a duplicate email, whatever its case', async () => {
    const body = signupBody({ email: 'dup@acme.test' });
    expect((await signup(body)).status).toBe(200);
    const r = await signup({ ...body, email: 'DUP@Acme.test', phone: nextPhone() });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('DUPLICATE');
  });

  it('concurrent sign-ups with one email create exactly one company', async () => {
    const body = signupBody({ email: 'race@acme.test', companyName: 'Race Co' });
    const rs = await Promise.all(Array.from({ length: 6 }, () => signup(body)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
    expect(Number((await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM companies WHERE name = 'Race Co'"))?.n)).toBe(1);
  });

  it('allows one account per mobile number, also under concurrency', async () => {
    const first = signupBody();
    expect((await signup(first)).status).toBe(200);
    const again = await signup(signupBody({ phone: first.phone }));
    expect([again.status, again.body.error.code, again.body.error.details[0].field]).toEqual([409, 'DUPLICATE', 'phone']);

    const phone = nextPhone();
    const rs = await Promise.all(Array.from({ length: 6 }, () => signup(signupBody({ phone, companyName: 'Phone Race' }))));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
    expect(Number((await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM companies WHERE contact_phone = ?', [phone]))?.n)).toBe(1);
  });

  it('concurrent different sign-ups all succeed', async () => {
    const rs = await Promise.all(Array.from({ length: 8 }, () => signup(signupBody())));
    expect(rs.map((r) => r.status)).toEqual(Array(8).fill(200));
  });

  it('cannot inject a role, access or platform admin', async () => {
    for (const extra of [{ role: 'PLATFORM' }, { role: 'SUPER_ADMIN' }, { access: 'COMPLIMENTARY' }, { companyId: '1' }, { seats: 1000 }]) {
      const r = await signup(signupBody(extra));
      expect([Object.keys(extra)[0], r.status]).toEqual([Object.keys(extra)[0], 400]);
    }
    const co = await newCompany();
    expect((await ctx.http.get(API + '/platform/companies').set(bearer(co.token))).status).toBe(401);
    expect((await paLogin(PASSWORD, co.email)).status).toBe(401);
    expect(Number((await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM platform_admins'))?.n)).toBe(1);
  });

  it('is rate limited per address', async () => {
    const small = await boot({ ...ENV, SIGNUP_LIMIT_PER_HOUR: '2' });
    try {
      const go = () => small.http.post(API + '/public/signup').set('X-Forwarded-For', '203.0.113.9').send(signupBody());
      expect((await go()).status).toBe(200);
      expect((await go()).status).toBe(200);
      const third = await go();
      expect(third.status).toBe(429);
      expect(third.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await small.close();
    }
  });
});

describe('trial expiry', () => {
  let co: Co;
  let empToken = '';
  let empRefresh = '';
  let code = '';
  const mobile = () => ctx.http.get(API + '/mobile/me').set(bearer(empToken)).set('X-Device-Id', 'phone-exp');

  beforeAll(async () => {
    co = await newCompany();
    const e = employee();
    expect((await adm(co.token).post('/employees', e)).status).toBe(201);
    code = `${co.loginCode}-${e.employeeCode}`;
    const l = await empLogin(code, 'phone-exp');
    expect(l.body.data.employee.employeeCode).toBe(code);
    empToken = l.body.data.accessToken;
    empRefresh = l.body.data.refreshToken;
    expect((await mobile()).status).toBe(200);
    await setAccess(co.id, new Date(Date.now() - 1000));
  });

  it('blocks dashboard reads and writes', async () => {
    for (const p of ['/employees', '/live', '/settings', '/alerts']) {
      const r = await adm(co.token).get(p);
      expect([p, r.status, r.body.error?.code]).toEqual([p, 402, 'SUBSCRIPTION_EXPIRED']);
    }
    expect((await addEmployee(co)).status).toBe(402);
  });

  it('keeps the account page reachable', async () => {
    const r = await adm(co.token).get('/account');
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ access: 'TRIAL', state: 'EXPIRED', daysLeft: 0 });
  });

  it('blocks the phone: API, login and refresh', async () => {
    const me = await mobile();
    expect([me.status, me.body.error.code]).toEqual([503, 'COMPANY_PAUSED']);
    const login = await empLogin(code, 'phone-exp');
    expect([login.status, login.body.error.code]).toEqual([503, 'COMPANY_PAUSED']);
    const refresh = await ctx.http.post(API + '/auth/refresh').send({ refreshToken: empRefresh, deviceId: 'phone-exp' });
    expect([refresh.status, refresh.body.error.code]).toEqual([503, 'COMPANY_PAUSED']);
  });

  it('still lets the dashboard sign in and refresh, only to see the account page', async () => {
    const login = await ctx.http.post(API + '/auth/admin/login').set('X-Forwarded-For', nextIp()).send({ email: co.email, password: PASSWORD });
    expect(login.status).toBe(200);
    const refresh = await ctx.http.post(API + '/auth/refresh').set('Cookie', co.cookie).send({});
    expect(refresh.status).toBe(200);
    expect((await adm(refresh.body.data.accessToken).get('/employees')).status).toBe(402);
    expect((await adm(refresh.body.data.accessToken).get('/account')).status).toBe(200);
  });

  it('extending the trial counts from now and restores access; the phone refresh token still works', async () => {
    const before = Date.now();
    const r = await plat.post(`/companies/${co.id}/extend-trial`, { days: 5 });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ state: 'OK', access: 'TRIAL' });
    expect(new Date(r.body.data.accessEndsAt).getTime()).toBeGreaterThanOrEqual(before + 5 * DAY - 1000);
    expect((await adm(co.token).get('/employees')).status).toBe(200);
    expect((await mobile()).status).toBe(200);
    const refresh = await ctx.http.post(API + '/auth/refresh').send({ refreshToken: empRefresh, deviceId: 'phone-exp' });
    expect([refresh.status, refresh.body.error?.code]).toEqual([200, undefined]);
  });

  it('extending a running trial adds to its end; bad values and paid companies are refused', async () => {
    const end = new Date((await companyRow(co.id)).accessEndsAt).getTime();
    const r = await plat.post(`/companies/${co.id}/extend-trial`, { days: 2 });
    expect(new Date(r.body.data.accessEndsAt).getTime()).toBe(end + 2 * DAY);
    for (const days of [0, 91, 1.5, -1]) expect((await plat.post(`/companies/${co.id}/extend-trial`, { days })).status).toBe(400);
    expect((await plat.post(`/companies/1/extend-trial`, { days: 2 })).status).toBe(409);
    expect((await plat.post(`/companies/999999/extend-trial`, { days: 2 })).status).toBe(404);
  });
});

describe('suspend and resume', () => {
  it('blocks everything except the account page until resumed', async () => {
    const co = await newCompany();
    const e = employee();
    await adm(co.token).post('/employees', e);
    const code = `${co.loginCode}-${e.employeeCode}`;
    expect((await empLogin(code)).status).toBe(200);
    expect((await plat.post(`/companies/${co.id}/suspend`)).body.data).toMatchObject({ status: 'SUSPENDED', state: 'SUSPENDED' });
    const d = await adm(co.token).get('/employees');
    expect([d.status, d.body.error.code]).toEqual([402, 'SUBSCRIPTION_EXPIRED']);
    expect(d.body.error.message).toContain('suspended');
    expect((await adm(co.token).get('/account')).body.data.state).toBe('SUSPENDED');
    expect((await empLogin(code)).body.error.code).toBe('COMPANY_PAUSED');
    // paying does not lift a suspension
    expect((await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 5 })).body.data.state).toBe('SUSPENDED');
    expect((await plat.post(`/companies/${co.id}/resume`)).body.data.state).toBe('OK');
    expect((await adm(co.token).get('/employees')).status).toBe(200);
    expect((await empLogin(code)).status).toBe(200);
  });
});

describe('a paused company keeps its phones signed in', () => {
  it('answers 503 on every mobile route and refresh, without using up the refresh token', async () => {
    const co = await newCompany();
    const e = employee();
    await adm(co.token).post('/employees', e);
    const login = await empLogin(`${co.loginCode}-${e.employeeCode}`, 'phone-pause');
    const { accessToken, refreshToken } = login.body.data;
    await plat.post(`/companies/${co.id}/suspend`);

    const h = { ...bearer(accessToken), 'X-Device-Id': 'phone-pause' };
    const routes: Array<['get' | 'post' | 'patch', string]> = [
      ['get', '/mobile/me'], ['get', '/mobile/config'], ['post', '/mobile/consent'], ['post', '/mobile/attendance/punch-in'], ['post', '/mobile/locations/batch'], ['post', '/mobile/visits/check-in'],
    ];
    for (const [method, p] of routes) {
      const r = await ctx.http[method](API + p).set(h);
      expect([p, r.status, r.body.error?.code]).toEqual([p, 503, 'COMPANY_PAUSED']);
    }
    const renew = () => ctx.http.post(API + '/auth/refresh').send({ refreshToken, deviceId: 'phone-pause' });
    for (let i = 0; i < 3; i++) {
      const r = await renew();
      expect([r.status, r.body.error.code]).toEqual([503, 'COMPANY_PAUSED']);
    }
    await plat.post(`/companies/${co.id}/resume`);
    const after = await renew();
    expect(after.status).toBe(200);
    expect((await ctx.http.get(API + '/mobile/me').set({ ...bearer(after.body.data.accessToken), 'X-Device-Id': 'phone-pause' })).status).toBe(200);
  });
});

describe('location retention', () => {
  it('keeps partitions for the longest retention of any company, suspended ones included', async () => {
    const co = await newCompany();
    expect((await ctx.http.put(API + '/admin/settings').set(bearer(co.token)).send({ retentionMonths: 24 })).status).toBe(200);
    await plat.post(`/companies/${co.id}/suspend`);

    const migrator = new Migrator(db);
    const [old, kept] = [monthBound(-30), monthBound(-20)];
    const part = (name: string, offset: number) => `PARTITION ${name} VALUES LESS THAN (TO_DAYS('${monthBound(offset).iso}'))`;
    await db.exec(`ALTER TABLE location_points REORGANIZE PARTITION p_before INTO (${part('p_before', -30)}, ${part(old.name, -29)}, ${part(kept.name, -19)}, ${part('p_gap', 0)})`);

    await ctx.app.get(RulesService).retention();
    const names = await migrator.partitionNames('location_points');
    expect(names).not.toContain(old.name);
    expect(names).toContain(kept.name);
  });
});

describe('activate', () => {
  it('counts calendar months, clamping to the end of short months', () => {
    const at = (s: string, m: number) => addMonths(new Date(s), m).toISOString();
    expect(at('2026-01-31T10:00:00.000Z', 1)).toBe('2026-02-28T10:00:00.000Z');
    expect(at('2028-01-31T10:00:00.000Z', 1)).toBe('2028-02-29T10:00:00.000Z');
    expect(at('2026-03-31T00:00:00.000Z', 1)).toBe('2026-04-30T00:00:00.000Z');
    expect(at('2026-11-30T00:00:00.000Z', 3)).toBe('2027-02-28T00:00:00.000Z');
    expect(at('2026-12-25T00:00:00.000Z', 36)).toBe('2029-12-25T00:00:00.000Z');
  });

  it('starts a paid plan from now, stacks on remaining paid time, restarts from now once lapsed', async () => {
    const co = await newCompany();
    const before = Date.now();
    const first = (await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 5 })).body.data;
    expect(first).toMatchObject({ access: 'PAID', state: 'OK', seats: 5 });
    const end1 = new Date(first.accessEndsAt).getTime();
    expect(end1).toBeGreaterThanOrEqual(addMonths(new Date(before), 1).getTime() - 1000);
    expect(end1).toBeLessThanOrEqual(addMonths(new Date(), 1).getTime() + 1000);

    const second = (await plat.post(`/companies/${co.id}/activate`, { months: 2, seats: 8 })).body.data;
    expect(new Date(second.accessEndsAt).getTime()).toBe(addMonths(new Date(end1), 2).getTime());
    expect(second.seats).toBe(8);

    await setAccess(co.id, new Date(Date.now() - 10 * DAY));
    expect((await adm(co.token).get('/employees')).body.error.message).toContain('plan has expired');
    const third = (await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 5 })).body.data;
    expect(new Date(third.accessEndsAt).getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
    expect(new Date(third.accessEndsAt).getTime()).toBeLessThanOrEqual(addMonths(new Date(), 1).getTime() + 1000);
  });

  it('refuses bad input', async () => {
    const co = await newCompany();
    for (const body of [{}, { months: 0, seats: 1 }, { months: 37, seats: 1 }, { months: 1, seats: 0 }, { months: 1.5, seats: 2 }, { months: '1', seats: 2 }]) {
      expect((await plat.post(`/companies/${co.id}/activate`, body)).status).toBe(400);
    }
    expect((await plat.post('/companies/999999/activate', { months: 1, seats: 1 })).status).toBe(404);
  });

  it('enforces seats on create, import and reactivation', async () => {
    const co = await newCompany();
    await addEmployee(co);
    const two = await addEmployee(co);
    await addEmployee(co);
    const tooFew = await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 2 });
    expect(tooFew.status).toBe(400);
    expect(tooFew.body.error.details[0].field).toBe('seats');
    expect((await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 4 })).status).toBe(200);
    expect((await addEmployee(co)).status).toBe(201);
    const over = await addEmployee(co);
    expect([over.status, over.body.error.code]).toEqual([409, 'CONFLICT']);

    // deactivating frees a seat; reactivating needs one
    expect((await adm(co.token).patch('/employees/' + two.body.data.id, { status: 'SUSPENDED' })).status).toBe(200);
    const filled = await addEmployee(co);
    expect(filled.status).toBe(201);
    expect((await adm(co.token).patch('/employees/' + two.body.data.id, { status: 'ACTIVE' })).status).toBe(409);
    expect((await adm(co.token).patch('/employees/' + two.body.data.id, { name: 'Renamed Person' })).status).toBe(200);
    expect((await adm(co.token).del('/employees/' + filled.body.data.id)).status).toBe(200);
    expect((await adm(co.token).patch('/employees/' + two.body.data.id, { status: 'ACTIVE' })).status).toBe(200);

    // import: one free seat, three rows
    await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 5 });
    const rows = [employee(), employee(), employee()].map((e) => `${e.employeeCode},${e.name},${e.phone},${e.password}`);
    const r = await ctx.http.post(API + '/admin/employees/import').set(bearer(co.token)).attach('file', Buffer.from(['employeeCode,name,phone,password', ...rows].join('\n')), 'e.csv');
    expect(r.status).toBe(200);
    expect(r.body.data.created).toBe(1);
    expect(r.body.data.rows.map((x: { ok: boolean }) => x.ok)).toEqual([true, false, false]);
    expect((await adm(co.token).get('/account')).body.data.activeEmployees).toBe(5);
  });

  it('holds the seat limit under concurrent creates and reactivations', async () => {
    const co = await newCompany();
    const idle: string[] = [];
    for (let i = 0; i < 4; i++) {
      const id = (await addEmployee(co)).body.data.id as string;
      await adm(co.token).patch('/employees/' + id, { status: 'SUSPENDED' });
      idle.push(id);
    }
    await plat.post(`/companies/${co.id}/activate`, { months: 1, seats: 2 });
    const rs = await Promise.all([...Array.from({ length: 4 }, () => addEmployee(co)), ...idle.map((id) => adm(co.token).patch('/employees/' + id, { status: 'ACTIVE' }))]);
    expect(rs.filter((r) => r.status < 300)).toHaveLength(2);
    expect((await adm(co.token).get('/account')).body.data.activeEmployees).toBe(2);
  });
});

describe('platform super admin', () => {
  const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const refresh = (cookie: string) => ctx.http.post(API + '/platform/auth/refresh').set('Cookie', cookie);

  it('is created from the environment only, and only once', async () => {
    const other = await boot({ ...ENV, PLATFORM_ADMIN_EMAIL: 'second@platform.local' });
    await other.close();
    const rows = await db.q<{ email: string }>('SELECT email FROM platform_admins');
    expect(rows.map((r) => r.email)).toEqual([PA.email]);
    await expect(db.exec("INSERT INTO platform_admins (email, password_hash) VALUES ('x@y.z','h')")).rejects.toThrow(/Duplicate/);
    for (const p of ['/platform/auth/signup', '/platform/auth/register', '/platform/admins']) expect((await ctx.http.post(API + p).send(PA)).status).toBe(404);
  });

  it('needs the right password and sets a strict cookie', async () => {
    expect((await paLogin('wrong-password-1')).body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await paLogin(PA.password, 'nobody@platform.local')).body.error.code).toBe('INVALID_CREDENTIALS');
    const r = await paLogin(PA.password, PA.email.toUpperCase());
    expect(r.status).toBe(200);
    expect(String(r.headers['set-cookie'])).toMatch(/ft_pa=.*Path=\/api\/v1\/platform\/auth.*HttpOnly.*SameSite=Strict/);
    expect(r.body.data.refreshToken).toBeUndefined();
  });

  it('keeps platform and company tokens apart', async () => {
    const co = await newCompany();
    for (const p of ['/employees', '/account', '/live', '/settings']) expect([p, (await adm(pa).get(p)).status]).toEqual([p, 401]);
    expect((await ctx.http.get(API + '/mobile/me').set(bearer(pa))).status).toBe(401);
    for (const p of ['/companies', '/enquiries', '/plan']) {
      expect((await ctx.http.get(API + '/platform' + p).set(bearer(co.token))).status).toBe(401);
      expect((await ctx.http.get(API + '/platform' + p)).status).toBe(401);
    }
    expect((await ctx.http.post(API + `/platform/companies/${co.id}/activate`).set(bearer(co.token)).send({ months: 36, seats: 99 })).status).toBe(401);
    // signed with the company key but the platform audience
    const forged = await new JwtService().signAsync({ sub: '1' }, { secret: 'test-secret-test-secret-test-secret-1234', audience: 'fieldtrack-platform' });
    expect((await ctx.http.get(API + '/platform/companies').set(bearer(forged))).status).toBe(401);
    // a company refresh token is no use on the platform side
    expect((await refresh('ft_pa=' + co.cookie.split('=')[1])).status).toBe(401);
  });

  it('rotates refresh tokens and logs out', async () => {
    const a = cookieOf(await paLogin());
    const r = await refresh(a);
    expect(r.status).toBe(200);
    expect((await ctx.http.get(API + '/platform/plan').set(bearer(r.body.data.accessToken))).status).toBe(200);
    const b = cookieOf(r);
    expect(b).not.toBe(a);
    expect((await refresh(a)).status).toBe(401);
    const both = await Promise.all([refresh(b), refresh(b)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 401]);
    const c = cookieOf(both.find((x) => x.status === 200)!);
    expect((await ctx.http.post(API + '/platform/auth/logout').set('Cookie', c)).body.data.loggedOut).toBe(true);
    expect((await refresh(c)).status).toBe(401);
    expect((await ctx.http.post(API + '/platform/auth/refresh')).status).toBe(401);
  });

  it('changes the password and ends other sessions', async () => {
    const session = cookieOf(await paLogin());
    const next = 'Another-pass-456';
    expect((await plat.post('/password', { currentPassword: 'wrong-one-123', newPassword: next })).status).toBe(400);
    expect((await plat.post('/password', { currentPassword: PA.password, newPassword: 'short1' })).status).toBe(400);
    expect((await plat.post('/password', { currentPassword: PA.password, newPassword: 'aaaaaaaaaaaa' })).status).toBe(400);
    expect((await plat.post('/password', { currentPassword: PA.password, newPassword: next })).body.data.changed).toBe(true);
    expect((await refresh(session)).status).toBe(401);
    expect((await paLogin()).status).toBe(401);
    expect((await paLogin(next)).status).toBe(200);
    expect((await plat.post('/password', { currentPassword: next, newPassword: PA.password })).status).toBe(200);
  });

  it('locks after five wrong passwords', async () => {
    await paLogin(); // resets the failure count
    for (let i = 0; i < 5; i++) expect((await paLogin('wrong-password-1')).body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await paLogin()).body.error.code).toBe('ACCOUNT_LOCKED');
    await db.exec('UPDATE platform_admins SET locked_until = ?', [new Date(Date.now() - 1000)]);
    expect((await paLogin()).status).toBe(200);
  });

  it('counts concurrent wrong passwords towards the lock', async () => {
    await paLogin();
    await Promise.all(Array.from({ length: 10 }, () => paLogin('wrong-password-1')));
    expect((await paLogin()).body.error.code).toBe('ACCOUNT_LOCKED');
    await db.exec('UPDATE platform_admins SET locked_until = NULL, failed_login_count = 0');
  });

  it('has three prices by team size and lets only the super admin edit them', async () => {
    const list = async () => (await ctx.http.get(API + '/public/plan')).body.data.tiers;
    expect((await list()).map((t: { pricePerUser: number; minUsers: number; maxUsers: number | null }) => [t.pricePerUser, t.minUsers, t.maxUsers])).toEqual([[199, 1, 3], [149, 4, 10], [99, 11, null]]);
    const id = Number((await list())[0].id);
    const co = await newCompany();
    for (const pricePerUser of [0, -5, 1.5, 100001]) expect((await plat.patch('/plan', { id, pricePerUser })).status).toBe(400);
    expect((await ctx.http.patch(API + '/platform/plan').set(bearer(co.token)).send({ id, pricePerUser: 1 })).status).toBe(401);
    expect((await plat.patch('/plan', { id: 9999, pricePerUser: 5 })).status).toBe(404);
    expect((await plat.patch('/plan', { id, pricePerUser: 210 })).body.data.tiers[0].pricePerUser).toBe(210);
    expect((await list()).map((t: { pricePerUser: number }) => t.pricePerUser)).toEqual([210, 149, 99]);
    await plat.patch('/plan', { id, pricePerUser: 199 });
  });

  it('lists companies with head counts only', async () => {
    const co = await newCompany();
    await addEmployee(co);
    const row = await companyRow(co.id);
    expect(row).toMatchObject({ activeEmployees: 1, dashboardUsers: 1, ownerEmail: co.email, phone: co.phone });
    expect(JSON.stringify(row)).not.toContain('password');
  });
});

describe('public enquiry', () => {
  const send = (body: object, from = nextIp()) => ctx.http.post(API + '/public/enquiry').set('X-Forwarded-For', from).send(body);
  const good = { name: 'Ravi Kumar', phone: '9123456780', email: 'ravi@x.test', companyName: 'Ravi Stores', message: 'Call me', consent: true };

  it('requires consent to be exactly true', async () => {
    const { consent: _, ...rest } = good;
    for (const body of [rest, { ...rest, consent: false }, { ...rest, consent: 'true' }, { ...rest, consent: 1 }, { ...good, consentText: 'mine' }, { ...good, phone: '12' }]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(Number((await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM enquiries'))?.n)).toBe(0);
  });

  it('is stored with the consent text and readable only by the super admin', async () => {
    expect((await send(good)).body.data).toEqual({ received: true });
    expect((await send({ name: 'Min Imal', phone: '9123456781', consent: true })).status).toBe(200);
    expect((await db.one<{ consent_text: string }>('SELECT consent_text FROM enquiries LIMIT 1'))?.consent_text).toBe(CONSENT_TEXT);
    const list = (await plat.get('/enquiries')).body.data;
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ name: 'Ravi Kumar', phone: '9123456780', companyName: 'Ravi Stores', message: 'Call me' });
    const co = await newCompany();
    expect((await ctx.http.get(API + '/platform/enquiries')).status).toBe(401);
    expect((await ctx.http.get(API + '/platform/enquiries').set(bearer(co.token))).status).toBe(401);
    expect((await ctx.http.get(API + '/public/enquiry')).status).toBe(404);
  });

  it('is rate limited per address', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await send(good, '203.0.113.50')).status);
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
  });
});
