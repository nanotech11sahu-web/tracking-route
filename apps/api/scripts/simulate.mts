// Device simulator: logs in demo employees, punches in, walks routes, sends batches, visits clients, punches out.
// Run (Node 22.6+): node apps/api/scripts/simulate.mts --url http://localhost:3100 --count 5 --minutes 10 --tick 5
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((s) => { const [k, ...v] = s.trim().split(/\s+/); return [k, v.join(' ') || 'true']; }));
const BASE = (args.url ?? 'http://localhost:3100') + '/api/v1';
const COUNT = Number(args.count ?? 5);
const MINUTES = Number(args.minutes ?? 10);
const TICK = Number(args.tick ?? 5);
const PASSWORD = args.password ?? 'test1234';
const CENTER = [28.6315, 77.2167];
const r7 = (v: number) => Math.round(v * 1e7) / 1e7;
const id = () => crypto.randomUUID();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(path: string, init: { method?: string; token?: string; device?: string; json?: unknown; form?: FormData } = {}) {
  const headers: Record<string, string> = {};
  if (init.token) headers.Authorization = 'Bearer ' + init.token;
  if (init.device) headers['X-Device-Id'] = init.device;
  if (init.json) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method: init.method ?? (init.json || init.form ? 'POST' : 'GET'), headers, body: init.form ?? (init.json ? JSON.stringify(init.json) : undefined) });
  const j = await res.json().catch(() => ({}));
  if (!j.success) throw new Error(`${path}: ${j.error?.code ?? res.status} ${j.error?.message ?? ''}`);
  return j.data;
}

async function employee(n: number) {
  const code = 'E' + String(n).padStart(3, '0');
  const device = 'sim-' + code;
  const log = (m: string) => console.log(`[${code}] ${m}`);
  const login = await call('/auth/employee/login', { json: { employeeCode: code, password: PASSWORD, device: { deviceId: device, model: 'Simulator', manufacturer: 'FieldTrack' } } });
  const auth = { token: login.accessToken as string, device };
  const cfg = await call('/mobile/config', auth).catch(() => ({}));
  await call('/mobile/consent', { ...auth, json: { consentVersion: String(cfg.consentVersion ?? '1') } }).catch(() => undefined);
  let [lat, lng] = [CENTER[0] + (Math.random() - 0.5) * 0.04, CENTER[1] + (Math.random() - 0.5) * 0.04];
  let heading = Math.random() * 360;
  const f = new FormData();
  for (const [k, v] of Object.entries({ clientSessionId: id(), lat: r7(lat), lng: r7(lng), accuracyM: 8, recordedAt: Date.now() })) f.append(k, String(v));
  const punch = await call('/mobile/attendance/punch-in', { ...auth, form: f });
  const sessionId = String(punch.session.id);
  log(`punched in, session ${sessionId}`);
  const clients: Array<{ id: string; lat: number; lng: number }> = await call('/mobile/clients?lat=' + lat + '&lng=' + lng, auth).catch(() => []);
  const end = Date.now() + MINUTES * 60000;
  let buf: unknown[] = [];
  let visited = false;
  while (Date.now() < end) {
    const stopped = Math.random() < 0.15;
    if (!stopped) {
      heading += (Math.random() - 0.5) * 40;
      const m = 6 * TICK; // ~6 m/s
      lat += (m * Math.cos((heading * Math.PI) / 180)) / 111320;
      lng += (m * Math.sin((heading * Math.PI) / 180)) / (111320 * Math.cos((lat * Math.PI) / 180));
    }
    buf.push({ clientPointId: id(), sessionId, lat: r7(lat), lng: r7(lng), accuracyM: 5 + Math.random() * 10, speedMps: stopped ? 0 : 6, bearing: ((heading % 360) + 360) % 360, provider: 'fused', recordedAt: Date.now(), batteryPct: 80 });
    if (buf.length >= 3) {
      await call('/mobile/locations/batch', { ...auth, json: { sessionId, points: buf } }).catch((e) => log(e.message));
      await call('/mobile/heartbeat', { ...auth, json: { sessionId, pendingPoints: 0 } }).catch(() => undefined);
      buf = [];
    }
    if (!visited && clients.length && Math.random() < 0.05) {
      visited = true;
      const c = clients[Math.floor(Math.random() * clients.length)];
      const v = new FormData();
      for (const [k, val] of Object.entries({ clientVisitId: id(), sessionId, clientId: c.id, lat: r7(c.lat), lng: r7(c.lng), accuracyM: 6, recordedAt: Date.now() })) v.append(k, String(val));
      const visit = await call('/mobile/visits/check-in', { ...auth, form: v }).catch((e) => log(e.message));
      if (visit) {
        log('checked in at a client');
        await sleep(TICK * 1000);
        const o = new FormData();
        o.append('outcome', 'INTERESTED');
        await call(`/mobile/visits/${visit.visit.id}/check-out`, { ...auth, form: o }).catch((e) => log(e.message));
      }
    }
    await sleep(TICK * 1000);
  }
  if (buf.length) await call('/mobile/locations/batch', { ...auth, json: { sessionId, points: buf } }).catch(() => undefined);
  const out = new FormData();
  for (const [k, v] of Object.entries({ sessionId, lat: r7(lat), lng: r7(lng), recordedAt: Date.now() })) out.append(k, String(v));
  await call('/mobile/attendance/punch-out', { ...auth, form: out });
  log('punched out');
}

console.log(`Simulating ${COUNT} employees for ${MINUTES} min against ${BASE}`);
await Promise.all(Array.from({ length: COUNT }, (_, i) => employee(i + 1).catch((e) => console.error(`[E${String(i + 1).padStart(3, '0')}] ${e.message}`))));
