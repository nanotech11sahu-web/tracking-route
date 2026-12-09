import { boot, resetDatabase } from './helpers';

describe('resilience', () => {
  it('stays up with the database down: live 200, ready 503', async () => {
    const ctx = await boot({ DB_PORT: '1' }, false);
    try {
      expect((await ctx.http.get('/api/v1/health/live')).status).toBe(200);
      const r = await ctx.http.get('/api/v1/health/ready');
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('DB_NOT_READY');
    } finally {
      await ctx.close();
    }
  });

  it('works with Redis configured but unreachable', async () => {
    await resetDatabase();
    const ctx = await boot({ REDIS_URL: 'redis://127.0.0.1:1' });
    try {
      const login = await ctx.http.post('/api/v1/auth/employee/login').send({ employeeCode: 'E002', password: 'test1234', device: { deviceId: 'phone-r1' } });
      const h = { Authorization: 'Bearer ' + login.body.data.accessToken, 'X-Device-Id': 'phone-r1' };
      await ctx.http.post('/api/v1/mobile/consent').set(h).send({ consentVersion: '1' });
      const p = await ctx.http.post('/api/v1/mobile/attendance/punch-in').set(h).field('clientSessionId', 'redis-down-01').field('lat', '28.6').field('lng', '77.2').field('recordedAt', String(Date.now()));
      expect(p.status).toBe(200);
      const b = await ctx.http.post('/api/v1/mobile/locations/batch').set(h).send({ sessionId: p.body.data.session.id, points: [{ clientPointId: 'redis-pt-01', lat: 28.6001, lng: 77.2, recordedAt: Date.now() }] });
      expect(b.body.data.accepted).toEqual(['redis-pt-01']);
      const ready = await ctx.http.get('/api/v1/health/ready');
      expect(ready.status).toBe(503);
      expect(JSON.stringify(ready.body)).toContain('redis');
    } finally {
      await ctx.close();
    }
  });
});
