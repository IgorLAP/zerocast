import { createServer, type Server, type Socket } from 'node:net';
import pg from 'pg';
import { createPool } from './create-pool.js';

const URL = 'postgres://u:p@localhost:5432/db';

describe('createPool', () => {
  const pools: pg.Pool[] = [];
  const logger = { warn: vi.fn(), error: vi.fn() };
  afterEach(async () => {
    vi.restoreAllMocks();
    logger.warn.mockReset();
    logger.error.mockReset();
    await Promise.all(pools.splice(0).map((pool) => pool.end()));
  });
  const make = (config: pg.PoolConfig = { connectionString: URL }) => {
    const pool = createPool(config, logger);
    pools.push(pool);
    return pool;
  };

  it('repassa a configuração ao pg.Pool', () => {
    expect(make({ connectionString: URL, max: 3 }).options.max).toBe(3);
  });

  describe('nova tentativa de conexão', () => {
    const fakeClient = { release: vi.fn() } as unknown as pg.PoolClient;

    it('falha na primeira → tenta de novo e devolve o cliente (promise)', async () => {
      const connect = vi
        .spyOn(pg.Pool.prototype, 'connect')
        .mockRejectedValueOnce(new Error('timeout exceeded when trying to connect') as never)
        .mockResolvedValueOnce(fakeClient as never);
      await expect(make().connect()).resolves.toBe(fakeClient);
      expect(connect).toHaveBeenCalledTimes(2);
      expect(logger.warn).toHaveBeenCalledWith(
        'Conexão com o banco falhou (timeout exceeded when trying to connect); tentando de novo.',
      );
    });

    it('a forma com callback, usada pelo pool.query, também tenta de novo e libera o cliente', async () => {
      vi.spyOn(pg.Pool.prototype, 'connect')
        .mockRejectedValueOnce(new Error('x') as never)
        .mockResolvedValueOnce(fakeClient as never);
      const client = await new Promise((resolve, reject) =>
        make().connect((err, c, done) => {
          if (err) return reject(err);
          done();
          resolve(c);
        }),
      );
      expect(client).toBe(fakeClient);
      expect(fakeClient.release).toHaveBeenCalled();
    });

    it('banco que não responde → duas tentativas, erro no log e consulta rejeitada', async () => {
      const sockets: Socket[] = [];
      const server: Server = createServer((socket) => sockets.push(socket));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };
      try {
        const pool = make({
          connectionString: `postgres://u:p@127.0.0.1:${port}/db`,
          connectionTimeoutMillis: 100,
        });
        await expect(pool.query('select 1')).rejects.toThrow(/timeout/i);
        expect(sockets).toHaveLength(2);
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.error).toHaveBeenCalledWith(
          expect.stringMatching(/^Conexão com o banco falhou de novo \(.*timeout.*\)\.$/i),
        );
      } finally {
        sockets.forEach((s) => s.destroy());
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  it('anexa o listener de erro e não derruba o processo', () => {
    const pool = make();
    expect(pool.listenerCount('error')).toBe(1);
    expect(() => pool.emit('error', new Error('boom'))).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith('Erro no pool: boom');
  });
});
