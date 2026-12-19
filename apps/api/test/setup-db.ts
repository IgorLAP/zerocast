import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { runMigrations } from '../src/db/migrate.js';

export const TEST_DATABASE_URL =
  process.env['TEST_DATABASE_URL'] ?? 'postgres://zerocast:zerocast@localhost:5432/zerocast_test';

const TABLES = [
  'users',
  'sessions',
  'email_tokens',
  'films',
  'film_subtitles',
  'watch_progress',
  'watchlist',
  'rate_limits',
  'pipeline_runs',
  'pipeline_renditions',
  'usage_snapshots',
];

/** Esvazia as tabelas entre testes; a linha única de `cost_lock` volta ao estado inicial. */
export async function resetDb(db: NodePgDatabase<Record<string, unknown>>): Promise<void> {
  await db.execute(sql.raw(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`));
  await db.execute(
    sql`UPDATE cost_lock SET locked = false, reason = NULL, locked_at = NULL, released_at = NULL, consecutive_failures = 0`,
  );
}

/** Global setup do vitest: cria o banco de teste se preciso e aplica as migrações. */
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`Nome de banco de teste inválido: ${name}`);
  }
  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (found.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  await runMigrations(TEST_DATABASE_URL);
}
