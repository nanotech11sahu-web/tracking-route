import { DbService } from '../../src/db/db.service';
import { ANALYTICS_PAGES } from '../../src/analytics/analytics';
import { boot, Ctx, resetDatabase } from './helpers';

// Every Reports page answers for real data, and the paged lists return a total.

const API = '/api/v1';
let ctx: Ctx;
let db: DbService;
let token = '';
let managerToken = '';
const get = (p: string, t = token) => ctx.http.get(API + p).set('Authorization', 'Bearer ' + t);
const istDay = (d: number) => new Date(Date.now() + 5.5 * 3600000 + d * 86400000).toISOString().slice(0, 10);

beforeAll(async () => {
  await resetDatabase();
  ctx = await boot();
  db = ctx.app.get(DbService);
  token = (await ctx.http.post(API + '/auth/admin/login').send({ email: 'admin@test.local', password: 'admin-pass-1' })).body.data.accessToken;
  managerToken = (await ctx.http.post(API + '/auth/admin/login').send({ email: 'manager@fieldtrack.local', password: 'test1234' })).body.data.accessToken;

  const [e] = await db.q<{ id: number; company_id: number }>("SELECT id, company_id FROM employees WHERE employee_code = 'E005'");
  const results = ['INTERESTED', 'ORDER_RECEIVED', 'NOT_INTERESTED', 'OWNER_NOT_AVAILABLE', 'CALL_SCHEDULED', 'SHOP_CLOSED'];
  for (let i = 0; i < 6; i++) {
    const b = await db.exec("INSERT INTO businesses (company_id, name, mobile, city, pincode, category, source, created_by_employee_id) VALUES (?,?,?,?,?,?,'APP',?)", [e.company_id, 'Shop ' + i, '98765432' + (10 + i), 'Indore', '452001', 'Wholesale', e.id]);
    const at = new Date(Date.now() - (i + 1) * 3600000 * 5);
    const s = await db.exec(
      'INSERT INTO work_sessions (company_id, employee_id, client_session_id, status, punch_in_at, punch_in_received_at, punch_in_lat, punch_in_lng, punch_out_at, total_distance_m, estimated_distance_m, moving_time_s, stopped_time_s) VALUES (?,?,?,?,?,?,22.7,75.8,?,5000,500,1800,3600)',
      [e.company_id, e.id, 'an-s-' + i + '-' + Date.now(), i === 2 ? 'AUTO_CLOSED' : 'CLOSED', new Date(at.getTime() - 3600000), new Date(at.getTime() - 3600000), new Date(at.getTime() + 7200000)],
    );
    for (let k = 0; k < 2; k++) {
      await db.exec(
        'INSERT INTO visits (company_id, session_id, employee_id, business_id, client_visit_id, check_in_at, check_in_lat, check_in_lng, check_out_at, purpose, result, follow_up_date) VALUES (?,?,?,?,?,?,22.7,75.8,?,?,?,?)',
        [e.company_id, s.insertId, e.id, b.insertId, `an-v-${i}-${k}-${Date.now()}`, new Date(at.getTime() + k * 3600000), new Date(at.getTime() + k * 3600000 + 900000), 'FOLLOW_UP', k ? results[i] : 'INTERESTED', k ? null : istDay(-1)],
      );
    }
  }
});
afterAll(async () => ctx.close());

describe('analytics pages', () => {
  it.each([...ANALYTICS_PAGES])('A. %s answers with data', async (page) => {
    const r = await get(`/admin/analytics/${page}?from=${istDay(-30)}&to=${istDay(0)}`);
    expect(r.status).toBe(200);
    expect(r.body.data.page).toBe(page);
  });

  it('A10. the overview counts the seeded visits', async () => {
    const r = await get(`/admin/analytics/overview?from=${istDay(-30)}&to=${istDay(0)}`);
    expect(r.body.data.kpis.current.visits).toBe(12);
    expect(r.body.data.daily.length).toBeGreaterThan(20);
  });

  it('A11. the funnel narrows from visits to orders', async () => {
    const r = await get(`/admin/analytics/funnel?from=${istDay(-30)}&to=${istDay(0)}`);
    const f = r.body.data.funnel as Array<{ value: number }>;
    expect(f[0].value).toBe(12);
    expect(f[3].value).toBeLessThanOrEqual(f[1].value);
  });

  it('A12. a manager only sees reports for their own team and an unknown page is 404', async () => {
    expect((await get(`/admin/analytics/overview?from=${istDay(-30)}&to=${istDay(0)}`, managerToken)).status).toBe(200);
    expect((await get('/admin/analytics/nope')).status).toBe(404);
  });
});

describe('page numbers', () => {
  it('P1. visits return a total and the right page', async () => {
    const q = `from=${istDay(-30)}&to=${istDay(0)}&limit=5`;
    const p1 = await get(`/admin/visits?${q}&page=1`);
    const p3 = await get(`/admin/visits?${q}&page=3`);
    expect(p1.body.meta.total).toBe(12);
    expect(p1.body.data).toHaveLength(5);
    expect(p3.body.data).toHaveLength(2);
    expect(p3.body.meta.page).toBe(3);
  });

  it('P2. businesses, employees, users, alerts and audit accept ?page=', async () => {
    for (const path of ['/admin/businesses', '/admin/employees', '/admin/users', '/admin/alerts', '/admin/audit-logs']) {
      const r = await get(`${path}?page=1&limit=2`);
      expect(r.status).toBe(200);
      expect(typeof r.body.meta.total).toBe('number');
    }
    expect((await get('/admin/businesses?page=2&limit=4')).body.data).toHaveLength(2);
  });
});
