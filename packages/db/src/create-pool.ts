import pg from 'pg';

export interface PoolLogger {
  warn(message: string): void;
  error(message: string): void;
}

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
  constructor(
    config: pg.PoolConfig,
    private readonly logger: PoolLogger,
  ) {
    super(config);
  }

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

/** Pool com nova tentativa de conexão; erros em conexões ociosas vão para o log, sem derrubar o processo. */
export function createPool(config: pg.PoolConfig, logger: PoolLogger): pg.Pool {
  const pool = new RetryingPool(config, logger);
  pool.on('error', (error) => logger.error(`Erro no pool: ${error.message}`));
  return pool;
}
