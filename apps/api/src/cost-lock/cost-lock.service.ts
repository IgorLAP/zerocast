import { BadGatewayException, Inject, Injectable, Logger } from '@nestjs/common';
import { costLock } from '@zerocast/db';
import { eq, sql } from 'drizzle-orm';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../db/db.module.js';
import { WORKER_CONCURRENCY, type WorkerConcurrency } from './worker-concurrency.js';

@Injectable()
export class CostLockService {
  private readonly logger = new Logger(CostLockService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(WORKER_CONCURRENCY) private readonly concurrency: WorkerConcurrency,
  ) {}

  /**
   * Restaura a concorrência do worker antes de destravar: se a Lambda falhar, a trava continua
   * ativa (o pipeline nunca aparece liberado com o worker ainda em 0). O `reason` fica como histórico.
   *
   * Tudo sob a linha da trava (`FOR UPDATE`), que a guard também segura enquanto zera a
   * concorrência: sem isso, a guard podia zerar o worker logo depois desta liberação e deixá-lo
   * em 0 com a trava desligada.
   */
  async release(): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM cost_lock WHERE id = 1 FOR UPDATE`);
      try {
        await this.concurrency.set(this.env.workerReservedConcurrency);
      } catch (error) {
        this.logger.error('Falha ao restaurar a concorrência do worker', error);
        throw new BadGatewayException({
          code: 'worker_unavailable',
          message: 'Não foi possível liberar o worker. A trava continua ativa.',
        });
      }
      await tx
        .update(costLock)
        .set({ locked: false, releasedAt: new Date(), consecutiveFailures: 0 })
        .where(eq(costLock.id, 1));
    });
  }
}
