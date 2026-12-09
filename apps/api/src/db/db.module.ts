import { Global, Module } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { ENV, type Env } from '../config/env.js';
import * as schema from './schema.js';

export const DB = Symbol('DB');
export type Database = NodePgDatabase<typeof schema>;

/** Pool com `max: 1` na Lambda (produção); `ssl` quando a URL pede `sslmode=require`. */
export function createDatabase(env: Pick<Env, 'databaseUrl' | 'nodeEnv'>): Database {
  const pool = new pg.Pool({
    connectionString: env.databaseUrl,
    max: env.nodeEnv === 'production' ? 1 : 10,
    ssl: env.databaseUrl.includes('sslmode=require') ? true : undefined,
  });
  return drizzle(pool, { schema });
}

@Global()
@Module({
  providers: [{ provide: DB, inject: [ENV], useFactory: createDatabase }],
  exports: [DB],
})
export class DbModule {}
