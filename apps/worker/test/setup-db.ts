import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/**
 * Banco próprio, ao lado do da API e do db (`zerocast_test` → `zerocast_test_worker`): o nx roda
 * os testes dos projetos em paralelo, e o TRUNCATE de um apagaria os dados do outro.
 */
export const TEST_DATABASE_URL = (() => {
  const url = new URL(
    process.env['TEST_DATABASE_URL'] ?? 'postgres://zerocast:zerocast@localhost:5432/zerocast_test',
  );
  url.pathname = `${url.pathname}_worker`;
  return url.toString();
})();

/** As migrações continuam na API, que é quem as gera e aplica. */
const migrationsFolder = fileURLToPath(
  new URL('../../../apps/api/src/db/migrations', import.meta.url),
);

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
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }
}
