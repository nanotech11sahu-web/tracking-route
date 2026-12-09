import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import type { DbService } from './db.service';
import { initialPartitions, monthBound, PARTITIONED_TABLES } from './partitions';

export function migrationsDir(): string {
  const candidates = [path.join(__dirname, '..', '..', 'migrations'), path.join(process.cwd(), 'migrations'), path.join(process.cwd(), 'apps', 'api', 'migrations')];
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error('migrations folder not found');
  return found;
}

export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
}

export class Migrator {
  private readonly log = new Logger('Migrator');

  constructor(private readonly db: DbService) {}

  async run(): Promise<string[]> {
    await this.db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) PRIMARY KEY, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const conn = await this.db.pool.getConnection();
    const applied: string[] = [];
    try {
      const [lockRows] = await conn.query("SELECT GET_LOCK('fieldtrack_migrations', 60) AS got");
      if ((lockRows as Array<{ got: number }>)[0].got !== 1) throw new Error('Could not take the migration lock');
      const [doneRows] = await conn.query('SELECT version FROM schema_migrations');
      const done = new Set((doneRows as Array<{ version: string }>).map((r) => r.version));
      const dir = migrationsDir();
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
      for (const file of files) {
        const version = file.replace(/\.sql$/, '');
        if (done.has(version)) continue;
        const sql = fs.readFileSync(path.join(dir, file), 'utf8').split('{{PARTITIONS}}').join(initialPartitions());
        for (const stmt of splitStatements(sql)) await conn.query(stmt);
        await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [version]);
        applied.push(version);
        this.log.log('Applied migration ' + version);
      }
    } finally {
      await conn.query("SELECT RELEASE_LOCK('fieldtrack_migrations')").catch(() => undefined);
      conn.release();
    }
    return applied;
  }

  async partitionNames(table: string): Promise<string[]> {
    const rows = await this.db.q<{ n: string }>(
      'SELECT PARTITION_NAME AS n FROM information_schema.PARTITIONS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND PARTITION_NAME IS NOT NULL ORDER BY PARTITION_ORDINAL_POSITION',
      [table],
    );
    return rows.map((r) => r.n);
  }

  async ensureFuturePartitions(monthsAhead = 2): Promise<string[]> {
    const created: string[] = [];
    for (const table of PARTITIONED_TABLES) {
      const have = new Set(await this.partitionNames(table));
      if (!have.size) continue;
      for (let i = 0; i <= monthsAhead; i++) {
        const m = monthBound(i);
        if (have.has(m.name)) continue;
        const next = monthBound(i + 1);
        await this.db.exec(`ALTER TABLE ${table} REORGANIZE PARTITION pmax INTO (
          PARTITION ${m.name} VALUES LESS THAN (TO_DAYS('${next.iso}')),
          PARTITION pmax VALUES LESS THAN MAXVALUE)`);
        created.push(table + '.' + m.name);
      }
    }
    return created;
  }

  async dropPartitionsOlderThan(months: number): Promise<string[]> {
    const cutoff = monthBound(-months).name;
    const dropped: string[] = [];
    for (const table of PARTITIONED_TABLES) {
      const names = (await this.partitionNames(table)).filter((n) => /^p\d{6}$/.test(n) && n < cutoff);
      if (!names.length) continue;
      await this.db.exec(`ALTER TABLE ${table} DROP PARTITION ${names.join(', ')}`);
      dropped.push(...names.map((n) => table + '.' + n));
    }
    return dropped;
  }
}
