import { Logger } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Env } from '../config/env.js';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;
export interface DatabaseHandle {
  db: Database;
  pool: pg.Pool;
}

/** Pool com `max: 1` na Lambda (produção); `ssl` quando a URL pede `sslmode=require`. */
export function createDatabase(env: Pick<Env, 'databaseUrl' | 'nodeEnv'>): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString: env.databaseUrl,
    max: env.nodeEnv === 'production' ? 1 : 10,
    ssl: env.databaseUrl.includes('sslmode=require') ? true : undefined,
  });
  // Erros em conexões ociosas não podem derrubar o processo.
  pool.on('error', (error) => new Logger('Database').error(`Erro no pool: ${error.message}`));
  return { db: drizzle(pool, { schema }), pool };
}
