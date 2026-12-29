import { createPool, schema, type Database } from '@zerocast/db';
import { drizzle } from 'drizzle-orm/node-postgres';

/** Teto de cada tentativa de conexão com o banco, como na API. */
const CONNECT_TIMEOUT_MS = 3000;

/** Banco com uma conexão só: cada Lambda atende uma invocação por vez. */
export function connectDatabase(databaseUrl: string): Database {
  const pool = createPool(
    {
      connectionString: databaseUrl,
      max: 1,
      ssl: /sslmode=(require|verify-full)/.test(databaseUrl) ? true : undefined,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    },
    console,
  );
  return drizzle(pool, { schema });
}

/**
 * Uma única promessa: invocações na partida a frio esperam a mesma inicialização. Se ela falhar,
 * a próxima invocação tenta de novo.
 */
export function initOnce<T>(init: () => Promise<T>): () => Promise<T> {
  let ready: Promise<T> | undefined;
  return () => {
    if (!ready) {
      const attempt = init();
      ready = attempt;
      attempt.catch(() => {
        if (ready === attempt) ready = undefined;
      });
    }
    return ready;
  };
}
