import { and, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { Database } from './database.js';
import { pipelineRenditions, pipelineRuns } from './schema.js';

/**
 * Operações do pipeline de conversão, compartilhadas pela API e pelo worker.
 *
 * A atomicidade vem de comandos SQL únicos (UPDATE condicional … RETURNING), nunca de ler e
 * depois escrever no JS. Toda operação que toca run e rendition trava primeiro a linha do run e
 * depois a da rendition, na mesma ordem, para que execuções concorrentes não entrem em deadlock.
 */

/** Quantidade de renditions de um run: a junção fecha quando `finishedCount` chega aqui. */
const RENDITIONS_PER_RUN = 4;
const QUEUED_TIMEOUT_MS = 15 * 60_000;
const PROCESSING_GRACE_S = 60;
const STALE_ERROR = 'tempo esgotado';
const NO_RENDITION_ERROR = 'nenhuma qualidade foi convertida';

export type RenditionResult =
  | { status: 'done'; durationMs: number; outputBytes: number; segmentCount: number }
  | { status: 'failed'; error: string };

/**
 * `queued`/`processing` → `processing`, com `attempts + 1` e `startedAt` (uma rendition já em
 * `processing` é a nova tentativa assíncrona da Lambda depois de uma queda). O run `queued` passa
 * a `processing`. `run_not_active` se o run não existe ou já terminou; `already_final` se a
 * rendition já é `done`/`failed` (ou não existe), e ela não é reiniciada.
 */
export async function startRendition(
  db: Database,
  runId: string,
  name: string,
  now: Date,
): Promise<'started' | 'run_not_active' | 'already_final'> {
  const { rows } = await db.execute<{ run_active: boolean; started: boolean }>(sql`
    WITH run AS (
      UPDATE pipeline_runs SET status = 'processing'
      WHERE id = ${runId} AND status IN ('queued', 'processing')
      RETURNING id
    ), rendition AS (
      UPDATE pipeline_renditions
      SET status = 'processing', attempts = attempts + 1, started_at = ${now}
      WHERE run_id = ${runId} AND name = ${name} AND status IN ('queued', 'processing')
        AND EXISTS (SELECT 1 FROM run)
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM run) AS run_active, EXISTS (SELECT 1 FROM rendition) AS started
  `);
  const [row] = rows;
  if (!row?.run_active) return 'run_not_active';
  return row.started ? 'started' : 'already_final';
}

/**
 * Grava o resultado da rendition e conta na junção, num só comando. Idempotente: só conta se a
 * rendition ainda não estava em estado final. `shouldAssemble` é true só para quem levou
 * `finishedCount` a 4 com o run ainda ativo. Run inexistente (conta excluída) resolve com false.
 */
export async function finishRendition(
  db: Database,
  runId: string,
  name: string,
  result: RenditionResult,
  now: Date,
): Promise<{ shouldAssemble: boolean }> {
  const done = result.status === 'done' ? result : null;
  const { rows } = await db.execute<{ finished_count: number; status: string }>(sql`
    WITH run AS (
      SELECT id FROM pipeline_runs WHERE id = ${runId} FOR UPDATE
    ), rendition AS (
      UPDATE pipeline_renditions
      SET status = ${result.status},
          finished_at = ${now},
          duration_ms = ${done?.durationMs ?? null},
          output_bytes = ${done?.outputBytes ?? null},
          segment_count = ${done?.segmentCount ?? null},
          error = ${result.status === 'failed' ? result.error : null}
      WHERE run_id = ${runId} AND name = ${name} AND status IN ('queued', 'processing')
        AND EXISTS (SELECT 1 FROM run)
      RETURNING 1
    ), counted AS (
      UPDATE pipeline_runs
      SET finished_count = finished_count + 1,
          done_count = done_count + ${done ? 1 : 0}::int
      WHERE id = ${runId} AND EXISTS (SELECT 1 FROM rendition)
      RETURNING finished_count, status
    )
    SELECT finished_count, status FROM counted
  `);
  const [row] = rows;
  return {
    shouldAssemble:
      row !== undefined &&
      row.finished_count === RENDITIONS_PER_RUN &&
      (row.status === 'queued' || row.status === 'processing'),
  };
}

/**
 * Reserva a montagem do master: marca `masterAssembledAt` se nulo e devolve as renditions
 * `done`. `null` se já montado, se o run não está ativo ou se a junção não fechou.
 */
export async function claimAssembly(
  db: Database,
  runId: string,
  now: Date,
): Promise<{ doneRenditions: string[] } | null> {
  const { rows } = await db.execute<{ name: string | null }>(sql`
    WITH claimed AS (
      UPDATE pipeline_runs SET master_assembled_at = ${now}
      WHERE id = ${runId} AND master_assembled_at IS NULL
        AND status IN ('queued', 'processing') AND finished_count >= ${RENDITIONS_PER_RUN}
      RETURNING id
    )
    SELECT r.name FROM claimed c
    LEFT JOIN pipeline_renditions r ON r.run_id = c.id AND r.status = 'done'
    ORDER BY r.name
  `);
  if (rows.length === 0) return null;
  return { doneRenditions: rows.flatMap((r) => (r.name === null ? [] : [r.name])) };
}

/**
 * Fecha o run depois do master: com alguma qualidade `done` → `ready`; sem nenhuma → `failed`.
 * Um run que a trava de custo já falhou continua `failed`.
 */
export async function completeRun(
  db: Database,
  runId: string,
  doneCount: number,
  now: Date,
): Promise<void> {
  await db
    .update(pipelineRuns)
    .set(
      doneCount > 0
        ? { status: 'ready', readyAt: now }
        : { status: 'failed', error: NO_RENDITION_ERROR },
    )
    .where(and(eq(pipelineRuns.id, runId), inArray(pipelineRuns.status, ['queued', 'processing'])));
}

/**
 * Execução vencida: rendition `processing` há mais que `workerTimeoutS + 60 s`, ou `queued` há
 * mais que 15 min (desde a criação do run), vira `failed` com "tempo esgotado". Passa por
 * `finishRendition` para contar na junção e devolve os runs cuja junção fechou.
 */
export async function markStaleRenditions(
  db: Database,
  now: Date,
  workerTimeoutS: number,
): Promise<string[]> {
  const processingCutoff = new Date(now.getTime() - (workerTimeoutS + PROCESSING_GRACE_S) * 1000);
  const queuedCutoff = new Date(now.getTime() - QUEUED_TIMEOUT_MS);
  const stale = await db
    .select({ runId: pipelineRenditions.runId, name: pipelineRenditions.name })
    .from(pipelineRenditions)
    .innerJoin(pipelineRuns, eq(pipelineRuns.id, pipelineRenditions.runId))
    .where(
      or(
        and(
          eq(pipelineRenditions.status, 'processing'),
          lt(pipelineRenditions.startedAt, processingCutoff),
        ),
        and(eq(pipelineRenditions.status, 'queued'), lt(pipelineRuns.createdAt, queuedCutoff)),
      ),
    );
  const toAssemble = new Set<string>();
  for (const { runId, name } of stale) {
    const { shouldAssemble } = await finishRendition(
      db,
      runId,
      name,
      { status: 'failed', error: STALE_ERROR },
      now,
    );
    if (shouldAssemble) toAssemble.add(runId);
  }
  return [...toAssemble];
}

/**
 * Runs `queued`/`processing` → `failed` com `reason`, e as renditions não finais deles também.
 * Trava os runs em ordem de id, para duas varreduras simultâneas não entrarem em deadlock.
 */
export async function failActiveRuns(db: Database, reason: string, now: Date): Promise<number> {
  const { rows } = await db.execute<{ count: number }>(sql`
    WITH target AS (
      SELECT id FROM pipeline_runs WHERE status IN ('queued', 'processing') ORDER BY id FOR UPDATE
    ), failed AS (
      UPDATE pipeline_runs SET status = 'failed', error = ${reason}
      WHERE id IN (SELECT id FROM target) AND status IN ('queued', 'processing')
      RETURNING id
    ), renditions AS (
      UPDATE pipeline_renditions SET status = 'failed', error = ${reason}, finished_at = ${now}
      WHERE run_id IN (SELECT id FROM failed) AND status IN ('queued', 'processing')
      RETURNING 1
    )
    SELECT count(*)::int AS count FROM failed
  `);
  return rows[0]?.count ?? 0;
}
