import type { PipelineRenditionName, PipelineRunView } from '@zerocast/contracts';
import type { pipelineRenditions, pipelineRuns } from '@zerocast/db';
import { LADDER, type RenditionName } from '@zerocast/hls';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** Não compila se as qualidades do contrato e as da escada HLS divergirem. */
const renditionNamesMatch: Same<PipelineRenditionName, RenditionName> = true;
void renditionNamesMatch;

const ACTIVE_STATUSES: ReadonlySet<PipelineRunView['status']> = new Set(['queued', 'processing']);

/**
 * Tempo em que um run `ready` mantém o master disponível: 1 h antes de o ciclo de vida do R2
 * (1 dia) poder apagar os segmentos, para a página nunca oferecer um vídeo já apagado.
 */
const READY_TTL_MS = 23 * 3_600_000;

/** Da menor para a maior qualidade. */
const RENDITION_ORDER: readonly RenditionName[] = [...LADDER]
  .sort((a, b) => a.width - b.width)
  .map((r) => r.name);

export function masterPath(runId: string): string {
  return `m/demo-${runId}/master.m3u8`;
}

export function toRunView(
  run: typeof pipelineRuns.$inferSelect,
  renditions: (typeof pipelineRenditions.$inferSelect)[],
  now: Date,
): PipelineRunView {
  const expired =
    run.status === 'ready' &&
    run.readyAt !== null &&
    now.getTime() - run.readyAt.getTime() > READY_TTL_MS;
  const ordered = [...renditions].sort(
    (a, b) =>
      RENDITION_ORDER.indexOf(a.name as RenditionName) -
      RENDITION_ORDER.indexOf(b.name as RenditionName),
  );
  return {
    id: run.id,
    clipSlug: run.clipSlug,
    status: run.status,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    readyAt: run.readyAt?.toISOString() ?? null,
    renditions: ordered.map((r) => ({
      name: r.name as PipelineRenditionName,
      status: r.status,
      queuedMs: r.startedAt ? r.startedAt.getTime() - run.createdAt.getTime() : null,
      startedAt: r.startedAt?.toISOString() ?? null,
      finishedAt: r.finishedAt?.toISOString() ?? null,
      durationMs: r.durationMs,
      outputBytes: r.outputBytes,
      segmentCount: r.segmentCount,
      error: r.error,
    })),
    masterUrlPath: run.status === 'ready' && !expired ? masterPath(run.id) : null,
    expired,
    assembling: run.masterAssembledAt !== null && ACTIVE_STATUSES.has(run.status),
  };
}
