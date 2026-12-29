import {
  COST_LOCK_ERROR,
  failActiveRuns,
  failStuckAssemblies,
  findRunsAwaitingAssembly,
  markStaleRenditions,
  schema,
  type Database,
} from '@zerocast/db';
import { sql } from 'drizzle-orm';
import type { Decision } from './decide.js';
import { metricSource, type MeasureOutcome } from './usage.js';
import type { WorkerControl } from './worker-control.js';

export interface ApplyDeps {
  db: Database;
  worker: WorkerControl;
  /** Timeout da Lambda do worker, para a varredura de renditions vencidas. */
  workerTimeoutS: number;
  now: () => Date;
}

export interface ApplyResult {
  /** A trava está ativa no banco depois desta execução. */
  locked: boolean;
  /** Esta execução ativou a trava. */
  newlyLocked: boolean;
  /** Runs ativos falhados pela trava nesta execução. */
  failedRuns: number;
  /**
   * Runs mandados para a montagem do master: os que a varredura fechou agora e os que já tinham a
   * junção fechada sem master reservado (montagem perdida, ex.: invocação que falhou antes).
   */
  assembled: string[];
  stuckAssemblies: number;
}

/**
 * Aplica a decisão: snapshots (só de medição ok), contador de falhas e trava. Com a trava ativa
 * (nova ou não), grava a trava primeiro (commitada: a API recusa runs novos na hora), zera a
 * concorrência do worker numa transação que segura a linha da trava e relê se ela continua ativa,
 * e só depois falha os runs ativos, tudo idempotente e repetido a cada execução. A liberação do
 * admin pega a mesma linha (`FOR UPDATE`) antes de restaurar a concorrência, então as duas nunca
 * se intercalam: sem isso, a guard podia zerar o worker logo depois de uma liberação e deixá-lo
 * em 0 com a trava desligada. A trava é commitada antes de zerar o worker para que uma falha no
 * commit nunca deixe o worker em 0 com a trava desfeita. Depois varre os runs vencidos: com a trava
 * ativa não sobra run ativo, então nada é montado. Erros na Lambda do worker não interrompem o
 * resto: sobem no fim, para a execução constar como falha.
 */
export async function applyDecision(
  deps: ApplyDeps,
  outcome: MeasureOutcome,
  decision: Decision,
): Promise<ApplyResult> {
  const { db, worker } = deps;
  const now = deps.now();
  const errors: unknown[] = [];

  if (outcome.ok && outcome.usage.length > 0) {
    await db.insert(schema.usageSnapshots).values(
      outcome.usage.map((u) => ({
        takenAt: now,
        metric: u.metric,
        value: u.value,
        limit: u.limit,
        source: metricSource(u.metric),
      })),
    );
  }

  const { locked, wasLocked } = await writeLock(db, decision, now);
  const newlyLocked = locked && !wasLocked;
  if (locked) {
    await db.transaction(async (tx) => {
      // Relê a trava sob a linha presa: se o admin liberou depois da gravação, não zera o worker.
      const { rows } = await tx.execute<{ locked: boolean }>(
        sql`SELECT locked FROM cost_lock WHERE id = 1 FOR UPDATE`,
      );
      if (rows[0]?.locked) await worker.block().catch((error: unknown) => errors.push(error));
    });
  }
  // A cada execução com a trava ativa, não só ao travar: pega o run que escapou (failActiveRuns
  // que caiu depois da trava gravada, ou run que a API criou depois de ler a trava destravada).
  const failedRuns = locked ? await failActiveRuns(db, COST_LOCK_ERROR, now) : 0;

  const closedNow = await markStaleRenditions(db, now, deps.workerTimeoutS);
  const assembled = [...new Set([...closedNow, ...(await findRunsAwaitingAssembly(db))])];
  for (const runId of assembled) {
    await worker.assemble(runId).catch((error: unknown) => errors.push(error));
  }
  const stuckAssemblies = await failStuckAssemblies(db, now);

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    const messages = errors.map((e) => (e instanceof Error ? e.message : String(e)));
    throw new AggregateError(errors, `Falhas na Lambda do worker: ${messages.join('; ')}`);
  }
  return { locked, newlyLocked, failedRuns, assembled, stuckAssemblies };
}

/**
 * Grava o contador e, se a decisão trouxe um motivo, trava, num só comando sobre a linha única.
 * O estado anterior vem do próprio banco: se o admin destravou depois da leitura da guard, a
 * trava só volta com um motivo novo, e o motivo de uma trava já ativa não é sobrescrito.
 */
async function writeLock(
  db: Database,
  decision: Decision,
  now: Date,
): Promise<{ locked: boolean; wasLocked: boolean }> {
  const reason = decision.reason;
  const { rows } = await db.execute<{ locked: boolean; was_locked: boolean }>(sql`
    WITH prev AS (SELECT locked FROM cost_lock WHERE id = 1 FOR UPDATE)
    UPDATE cost_lock c
    SET consecutive_failures = ${decision.consecutiveFailures},
        locked = c.locked OR ${reason}::text IS NOT NULL,
        reason = CASE WHEN NOT c.locked AND ${reason}::text IS NOT NULL THEN ${reason}::text ELSE c.reason END,
        locked_at = CASE WHEN NOT c.locked AND ${reason}::text IS NOT NULL THEN ${now}::timestamptz ELSE c.locked_at END
    FROM prev
    WHERE c.id = 1
    RETURNING c.locked AS locked, prev.locked AS was_locked
  `);
  const [row] = rows;
  if (!row) throw new Error('Linha da trava de custo (cost_lock id = 1) não encontrada');
  return { locked: row.locked, wasLocked: row.was_locked };
}
