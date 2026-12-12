import { Logger } from '@nestjs/common';
import { createDatabase } from './create-database.js';

const URL = 'postgres://u:p@localhost:5432/db';

describe('createDatabase', () => {
  const pools: { end(): Promise<void> }[] = [];
  afterEach(async () => {
    await Promise.all(pools.splice(0).map((pool) => pool.end()));
  });
  const make = (databaseUrl: string, nodeEnv: 'production' | 'development') => {
    const handle = createDatabase({ databaseUrl, nodeEnv });
    pools.push(handle.pool);
    return handle.pool;
  };

  it('usa max 1 em produção e 10 fora dela', () => {
    expect(make(URL, 'production').options.max).toBe(1);
    expect(make(URL, 'development').options.max).toBe(10);
  });

  it('ativa ssl só com sslmode=require', () => {
    expect(make(`${URL}?sslmode=require`, 'production').options.ssl).toBe(true);
    expect(make(URL, 'production').options.ssl).toBeUndefined();
  });

  it('anexa o listener de erro e não derruba o processo', () => {
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const pool = make(URL, 'development');
    expect(pool.listenerCount('error')).toBe(1);
    expect(() => pool.emit('error', new Error('boom'))).not.toThrow();
    expect(logError).toHaveBeenCalledWith('Erro no pool: boom');
    logError.mockRestore();
  });
});
