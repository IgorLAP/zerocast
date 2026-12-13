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

/**
 * Teto de cada tentativa de conexão. Duas tentativas (6 s) e a consulta cabem no timeout de 10 s
 * da Lambda; sem teto, uma conexão travada na retomada do Neon prendia a Lambda até o timeout,
 * sem log de erro.
 */
const CONNECT_TIMEOUT_MS = 3000;

type ConnectCallback = (
  err: Error | undefined,
  client: pg.PoolClient | undefined,
  done: (release?: unknown) => void,
) => void;

/**
 * Pool que tenta a conexão uma segunda vez antes de desistir: a retomada do Neon depois de
 * ociosidade às vezes trava a primeira conexão, e a seguinte passa. O `pool.query` (usado pelo
 * Drizzle) chama `this.connect(callback)`, então a nova tentativa vale para toda consulta.
 */
class RetryingPool extends pg.Pool {
  private readonly logger = new Logger('Database');

  override connect(): Promise<pg.PoolClient>;
  override connect(callback: ConnectCallback): void;
  override connect(callback?: ConnectCallback): Promise<pg.PoolClient> | void {
    const result = super.connect().catch((first: Error) => {
      this.logger.warn(`Conexão com o banco falhou (${first.message}); tentando de novo.`);
      return super.connect().catch((second: Error) => {
        this.logger.error(`Conexão com o banco falhou de novo (${second.message}).`);
        throw second;
      });
    });
    if (!callback) return result;
    result.then(
      (client) => callback(undefined, client, (release) => client.release(release as boolean)),
      (error: Error) => callback(error, undefined, () => undefined),
    );
  }
}

/** Pool com `max: 1` na Lambda (produção); `ssl` quando a URL pede `sslmode=require`. */
export function createDatabase(
  env: Pick<Env, 'databaseUrl' | 'nodeEnv'>,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
): DatabaseHandle {
  const pool = new RetryingPool({
    connectionString: env.databaseUrl,
    max: env.nodeEnv === 'production' ? 1 : 10,
    ssl: env.databaseUrl.includes('sslmode=require') ? true : undefined,
    connectionTimeoutMillis: connectTimeoutMs,
  });
  // Erros em conexões ociosas não podem derrubar o processo.
  pool.on('error', (error) => new Logger('Database').error(`Erro no pool: ${error.message}`));
  return { db: drizzle(pool, { schema }), pool };
}
