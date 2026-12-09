import 'reflect-metadata';
import { loadDotEnv, loadEnv } from '../config/env';
import { DbService } from './db.service';
import { Migrator } from './migrator';

async function main() {
  loadDotEnv();
  const env = loadEnv();
  const db = new DbService(env);
  try {
    const applied = await new Migrator(db).run();
    console.log(applied.length ? 'Applied: ' + applied.join(', ') : 'Database is up to date');
  } finally {
    await db.pool.end();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
