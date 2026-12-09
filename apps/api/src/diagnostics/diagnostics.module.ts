import { Controller, Get, Inject, Injectable, Module, Param, Query } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';
import { Migrator } from '../db/migrator';
import { RedisService } from '../infra/redis.service';
import { LiveService } from '../live/live.service';
import { WsHub } from '../live/ws.hub';
import { FileService } from '../files/file.service';
import { JobRunner } from '../jobs/job-runner';
import { SchedulerService } from '../jobs/scheduler.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Public } from '../auth/decorators';
import { AppError } from '../common/errors';

const START = new Date().toISOString();
const PROBE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const withTimeout = <T>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} timed out after ${ms} ms`)), ms))]);

@Injectable()
export class DiagnosticsService {
  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
    private readonly live: LiveService,
    private readonly hub: WsHub,
    private readonly files: FileService,
    private readonly jobs: JobRunner,
    private readonly scheduler: SchedulerService,
    private readonly push: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async run(name: string): Promise<Record<string, unknown>> {
    const checks: Record<string, () => Promise<Record<string, unknown>>> = {
      info: async () => this.info(),
      ip: () => this.ip(),
      db: () => this.dbCheck(),
      redis: () => this.redisCheck(),
      cloudinary: () => this.cloud(),
      persist: async () => this.persist(),
      jobs: async () => ({ ok: true, backlog: this.jobs.backlog, processed: this.jobs.processed, failed: this.jobs.failed, scheduled: this.db.ready ? await this.scheduler.status() : [] }),
    };
    const fn = checks[name];
    if (!fn) return { ok: false, error: 'Unknown check' };
    try {
      return await fn();
    } catch (e) {
      return { ok: false, error: (e as Error).message, code: (e as { code?: string }).code ?? null };
    }
  }

  info() {
    return {
      ok: true, node: process.version, startedAt: START, env: this.env.NODE_ENV, liveMode: this.live.mode, partitioned: this.db.partitioned,
      cloudinaryConfigured: this.files.configured, redisConfigured: !!this.env.REDIS_URL, pushEnabled: this.push.enabled, dbReady: this.db.ready, dbError: this.db.lastError,
      queueMode: this.env.QUEUE_MODE, scheduler: this.env.SCHEDULER, socketConnections: this.hub.connections, apiBase: '/api/v1',
    };
  }

  async ip() {
    const r = await withTimeout(fetch('https://api.ipify.org?format=json'), 8000, 'IP lookup');
    const j = (await r.json()) as { ip: string };
    return { ok: true, outboundIp: j.ip, note: 'Add this IP under Remote MySQL if the database is on another server. Check again after a restart to see whether it changes.' };
  }

  async dbCheck() {
    if (!this.db.ready) return { ok: false, error: 'Database not connected: ' + this.db.lastError, hint: 'Check DB_HOST, DB_USER, DB_PASSWORD, DB_NAME. If the error mentions caching_sha2_password set DB_SSL=true. If access is denied, add this app IP under Remote MySQL.' };
    const [v] = await this.db.q<{ version: string; now: Date }>('SELECT VERSION() AS version, NOW(3) AS now');
    const m = new Migrator(this.db);
    const migrations = await this.db.q<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
    const [{ employees }] = await this.db.q<{ employees: number }>('SELECT COUNT(*) AS employees FROM employees');
    const [{ points }] = await this.db.q<{ points: number }>('SELECT COUNT(*) AS points FROM location_points');
    await this.db.exec('DROP TABLE IF EXISTS ft_probe');
    await this.db.exec('CREATE TABLE ft_probe (id INT AUTO_INCREMENT PRIMARY KEY, k VARCHAR(20) NOT NULL, UNIQUE KEY uq_k (k)) ENGINE=InnoDB');
    await this.db.exec("INSERT IGNORE INTO ft_probe (k) VALUES ('a'), ('b')");
    const dup = await this.db.exec("INSERT IGNORE INTO ft_probe (k) VALUES ('a'), ('c')");
    await this.db.exec('DROP TABLE ft_probe');
    return {
      ok: true, version: v.version, serverTime: v.now, migrations: migrations.map((x) => x.version),
      partitions: { location_points: await m.partitionNames('location_points'), device_events: await m.partitionNames('device_events') },
      employees, points, insertIgnoreAffectedRows: dup.affectedRows + ' (1 expected)',
    };
  }

  async redisCheck() {
    if (!this.env.REDIS_URL) return { ok: false, error: 'REDIS_URL is not set. The app works without Redis and keeps live positions in the database.' };
    const r = this.redis.create(this.env.REDIS_URL);
    try {
      await withTimeout(r.connect(), 10000, 'Redis connect');
      const key = 'ft:diag:' + Date.now();
      await r.set(key, 'hello', 'EX', 30);
      return { ok: (await r.get(key)) === 'hello', ping: await r.ping(), appLiveMode: this.live.mode };
    } finally {
      r.disconnect();
    }
  }

  async cloud() {
    if (!this.files.configured) return { ok: false, error: 'CLOUDINARY_URL is not set. Punch-ins that require a selfie will fail with STORAGE_UNAVAILABLE until it is set.' };
    const id = await withTimeout(this.files.uploadImage(0, 'selfies', PROBE_PNG, 10000), 20000, 'Cloudinary upload');
    const url = this.files.signedUrl(id, 60);
    await this.files.delete(id);
    return { ok: true, privateUpload: true, signedUrlSample: url.replace(/signature=[^&]+/, 'signature=…'), deleted: true };
  }

  persist() {
    const dir = path.join(process.cwd(), 'data');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'counter.txt');
    let n = 0;
    try {
      n = Number(fs.readFileSync(f, 'utf8')) || 0;
    } catch {
      n = 0;
    }
    fs.writeFileSync(f, String(++n));
    return { ok: true, counter: n, startedAt: START, note: 'Open once, restart or redeploy, open again. If the counter keeps growing, files survive restarts. If it goes back to 1, they do not.' };
  }
}

@Controller('diag')
export class DiagnosticsController {
  constructor(private readonly diag: DiagnosticsService, @Inject(ENV) private readonly env: Env) {}

  @Public() @Get(':name')
  run(@Param('name') name: string, @Query('key') key: string) {
    if (!this.env.TEST_KEY) throw new AppError('DIAG_DISABLED', 'Set the TEST_KEY environment variable to use diagnostics');
    if (key !== this.env.TEST_KEY) throw new AppError('UNAUTHENTICATED', 'Wrong or missing key');
    return this.diag.run(name);
  }
}

@Module({ controllers: [DiagnosticsController], providers: [DiagnosticsService] })
export class DiagnosticsModule {}
