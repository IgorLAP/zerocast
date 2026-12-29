import { Logger } from '@nestjs/common';
import { createPool, schema, type Database } from '@zerocast/db';
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import type { Env } from '../config/env.js';

export type { Database };
export interface DatabaseHandle {
  db: Database;
  pool: pg.Pool;
}

/**
 * Teto de cada tentativa de conexão. Duas tentativas (6 s) e a consulta cabem no timeout de 10 s
 * da Lambda; sem teto, uma conexão travada na retomada do Neon prendia a Lambda até o timeout,
 * sem log de erro.
 */
const CONNECT_TIMEOUT_MS = 3000;

/** Pool com `max: 1` na Lambda (produção); `ssl` quando a URL pede `sslmode=require` ou `verify-full`. */
export function createDatabase(
  env: Pick<Env, 'databaseUrl' | 'nodeEnv'>,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
): DatabaseHandle {
  const pool = createPool(
    {
      connectionString: env.databaseUrl,
      max: env.nodeEnv === 'production' ? 1 : 10,
      ssl: /sslmode=(require|verify-full)/.test(env.databaseUrl) ? true : undefined,
      connectionTimeoutMillis: connectTimeoutMs,
    },
    new Logger('Database'),
  );
  return { db: drizzle(pool, { schema }), pool };
}
