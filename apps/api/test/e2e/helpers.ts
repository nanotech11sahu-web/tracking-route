import * as mysql from 'mysql2/promise';
import { AddressInfo } from 'net';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../../src/main';
import { Env, loadEnv } from '../../src/config/env';
import { DbService } from '../../src/db/db.service';
import { WsHub } from '../../src/live/ws.hub';

export const DB = {
  host: process.env.TEST_DB_HOST ?? '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT ?? 3306),
  user: process.env.TEST_DB_USER ?? 'fieldtrack',
  password: process.env.TEST_DB_PASSWORD ?? 'fieldtrack-dev-pw',
  database: process.env.TEST_DB_NAME ?? 'fieldtrack_test',
  ssl: (process.env.TEST_DB_SSL ?? 'true') === 'true',
};

export async function resetDatabase() {
  const conn = await mysql.createConnection({ host: DB.host, port: DB.port, user: DB.user, password: DB.password, database: DB.database, ssl: DB.ssl ? { rejectUnauthorized: false } : undefined });
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  const [rows] = await conn.query('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
  for (const r of rows as Array<{ t: string }>) await conn.query('DROP TABLE IF EXISTS `' + r.t + '`');
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  await conn.end();
}

export function testEnv(over: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    DB_HOST: DB.host,
    DB_PORT: String(DB.port),
    DB_USER: DB.user,
    DB_PASSWORD: DB.password,
    DB_NAME: DB.database,
    DB_SSL: String(DB.ssl),
    ADMIN_EMAIL: 'admin@test.local',
    ADMIN_PASSWORD: 'admin-pass-1',
    SEED_DEMO: 'true',
    TEST_KEY: 'diag-key',
    CRON_SECRET: 'cron-secret',
    SCHEDULER: 'off',
    LOG_LEVEL: 'silent',
    LOGIN_LIMIT_PER_MIN: '1000',
    BATCH_LIMIT_PER_MIN: '1000',
    ...over,
  });
}

export interface Ctx {
  app: NestExpressApplication;
  http: ReturnType<typeof request>;
  url: string;
  close: () => Promise<void>;
}

export async function boot(over: Record<string, string> = {}, waitDb = true): Promise<Ctx> {
  const app = await createApp(testEnv(over));
  app.get(WsHub).attach(app.getHttpServer());
  await app.listen(0, '127.0.0.1');
  if (waitDb) await app.get(DbService).whenReady();
  const port = (app.getHttpServer().address() as AddressInfo).port;
  return { app, http: request(app.getHttpServer()), url: `127.0.0.1:${port}`, close: () => app.close() };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
