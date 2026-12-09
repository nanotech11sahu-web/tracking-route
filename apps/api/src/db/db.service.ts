import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as mysql from 'mysql2/promise';
import { ENV, Env } from '../config/env';
import { Migrator } from './migrator';
import { Seeder } from './seeder';

export type Row = Record<string, unknown>;
export type Param = string | number | bigint | boolean | Date | null | Buffer | Param[] | Param[][];

export interface ExecResult {
  affectedRows: number;
  insertId: number;
  changedRows?: number;
}

@Injectable()
export class DbService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Db');
  readonly pool: mysql.Pool;
  ready = false;
  lastError: string | null = 'Starting';
  partitioned = false;
  private retry?: NodeJS.Timeout;
  private readyWaiters: Array<() => void> = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.pool = mysql.createPool({
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      ssl: env.DB_SSL ? { rejectUnauthorized: false } : undefined,
      connectionLimit: env.DB_POOL,
      connectTimeout: 10000,
      timezone: 'Z',
      decimalNumbers: true,
      supportBigNumbers: true,
      bigNumberStrings: false,
      charset: 'utf8mb4_unicode_ci',
      dateStrings: false,
      ...(env.DB_ALLOW_PUBLIC_KEY ? { allowPublicKeyRetrieval: true } : {}),
    } as mysql.PoolOptions);
    this.pool.on('connection', (conn) => {
      conn.query("SET time_zone = '+00:00', SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO'");
    });
  }

  async q<T = Row>(sql: string, params: Param[] = []): Promise<T[]> {
    const [rows] = await this.pool.query(sql, params);
    return rows as T[];
  }

  async one<T = Row>(sql: string, params: Param[] = []): Promise<T | null> {
    const rows = await this.q<T>(sql, params);
    return rows[0] ?? null;
  }

  async exec(sql: string, params: Param[] = []): Promise<ExecResult> {
    const [res] = await this.pool.query(sql, params);
    return res as unknown as ExecResult;
  }

  async tx<T>(fn: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const out = await fn(conn);
      await conn.commit();
      return out;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      throw e;
    } finally {
      conn.release();
    }
  }

  whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise((res) => this.readyWaiters.push(res));
  }

  async onModuleInit() {
    void this.init();
  }

  async onModuleDestroy() {
    if (this.retry) clearTimeout(this.retry);
    await this.pool.end().catch(() => undefined);
  }

  private async init() {
    try {
      await this.pool.query('SELECT 1');
      const migrator = new Migrator(this);
      if (this.env.RUN_MIGRATIONS) await migrator.run();
      this.partitioned = (await migrator.partitionNames('location_points')).length > 0;
      await new Seeder(this, this.env).run();
      this.ready = true;
      this.lastError = null;
      this.log.log('Database ready');
      this.readyWaiters.splice(0).forEach((r) => r());
    } catch (e) {
      this.ready = false;
      this.lastError = (e as Error).message;
      this.log.error('Database not ready: ' + this.lastError + ' (retrying in 15 s)');
      this.retry = setTimeout(() => void this.init(), 15000);
    }
  }
}
