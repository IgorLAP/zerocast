import { Logger } from '@nestjs/common';
import { createServer, type Server, type Socket } from 'node:net';
import pg from 'pg';
import { createDatabase } from './create-database.js';

const URL = 'postgres://u:p@localhost:5432/db';

describe('createDatabase', () => {
  const pools: { end(): Promise<void> }[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(pools.splice(0).map((pool) => pool.end()));
  });
  const make = (
    databaseUrl: string,
    nodeEnv: 'production' | 'development',
    connectTimeoutMs?: number,
  ) => {
    const handle = createDatabase({ databaseUrl, nodeEnv }, connectTimeoutMs);
    pools.push(handle.pool);
    return handle.pool;
  };

  it('limita a espera pela conexão em 3 s', () => {
    expect(make(URL, 'production').options.connectionTimeoutMillis).toBe(3000);
  });

  describe('nova tentativa de conexão', () => {
    const fakeClient = { release: vi.fn() } as unknown as pg.PoolClient;

    it('falha na primeira → tenta de novo e devolve o cliente (promise)', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const connect = vi
        .spyOn(pg.Pool.prototype, 'connect')
        .mockRejectedValueOnce(new Error('timeout exceeded when trying to connect') as never)
        .mockResolvedValueOnce(fakeClient as never);
      await expect(make(URL, 'production').connect()).resolves.toBe(fakeClient);
      expect(connect).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledWith(
        'Conexão com o banco falhou (timeout exceeded when trying to connect); tentando de novo.',
      );
    });

    it('a forma com callback, usada pelo pool.query, também tenta de novo', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      vi.spyOn(pg.Pool.prototype, 'connect')
        .mockRejectedValueOnce(new Error('x') as never)
        .mockResolvedValueOnce(fakeClient as never);
      const client = await new Promise((resolve, reject) =>
        make(URL, 'production').connect((err, c) => (err ? reject(err) : resolve(c))),
      );
      expect(client).toBe(fakeClient);
    });

    it('banco que não responde → duas tentativas, erro no log e consulta rejeitada', async () => {
      const sockets: Socket[] = [];
      const server: Server = createServer((socket) => sockets.push(socket));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      try {
        const pool = make(`postgres://u:p@127.0.0.1:${port}/db`, 'production', 100);
        await expect(pool.query('select 1')).rejects.toThrow(/timeout/i);
        expect(sockets).toHaveLength(2);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledWith(
          expect.stringMatching(/^Conexão com o banco falhou de novo \(.*timeout.*\)\.$/i),
        );
      } finally {
        sockets.forEach((s) => s.destroy());
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  it('usa max 1 em produção e 10 fora dela', () => {
    expect(make(URL, 'production').options.max).toBe(1);
    expect(make(URL, 'development').options.max).toBe(10);
  });

  it('ativa ssl só com sslmode=require ou verify-full', () => {
    expect(make(`${URL}?sslmode=require`, 'production').options.ssl).toBe(true);
    expect(make(`${URL}?sslmode=verify-full`, 'production').options.ssl).toBe(true);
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
