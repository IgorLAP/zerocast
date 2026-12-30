import { findDemoClip } from '@zerocast/catalog';
import type { PipelineRenditionView, PipelineRunView } from '@zerocast/contracts';

/*
 * Dados e formatação do raio-x, os mesmos de apps/web/src/app/pipeline/run-xray.tsx.
 * Duplicados de propósito: são poucas funções puras, e o original vive num componente React.
 */

export const RUN_LABELS: Record<PipelineRunView['status'], string> = {
  queued: 'Na fila',
  processing: 'Convertendo',
  ready: 'Pronto',
  failed: 'Falhou',
};

export const RENDITION_LABELS: Record<PipelineRenditionView['status'], string> = {
  queued: 'Na fila',
  processing: 'Convertendo',
  done: 'Concluída',
  failed: 'Falhou',
};

export const EMPTY = '—';
/** Texto acessível ao lado do cronômetro, cujo tempo é `aria-hidden`. */
export const RUNNING_TEXT = 'em andamento';
export const EXPIRED_NOTICE = 'O vídeo convertido foi apagado; converta de novo para assistir.';

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

/** Run ainda andando: na fila ou convertendo. */
export function isActiveRun(run: PipelineRunView): boolean {
  return run.status === 'queued' || run.status === 'processing';
}

/** `12300` → "12,3 s"; `null` → "—". */
export function seconds(ms: number | null): string {
  return ms === null ? EMPTY : `${decimal.format(ms / 1000)} s`;
}

/** `850000` → "850 KB"; `2400000` → "2,4 MB"; `null` → "—". */
export function size(bytes: number | null): string {
  if (bytes === null) return EMPTY;
  if (bytes < 1_000_000) return `${integer.format(bytes / 1000)} KB`;
  return `${decimal.format(bytes / 1_000_000)} MB`;
}

/** Título do clipe pelo catálogo (inclui aposentados); slug desconhecido → o próprio slug. */
export function clipTitle(slug: string): string {
  return findDemoClip(slug)?.title ?? slug;
}

/** Qualidades concluídas. */
export function doneCount(run: PipelineRunView): number {
  return run.renditions.filter((r) => r.status === 'done').length;
}

/**
 * Estado geral do run em pt-BR: na fila → convertendo → montando → pronto
 * ("Pronto (3 de 4 qualidades)" no pronto parcial).
 */
export function runLabel(run: PipelineRunView): string {
  const total = run.renditions.length;
  const done = doneCount(run);
  if (run.assembling) return 'Montando';
  if (run.status === 'ready' && done < total) return `Pronto (${done} de ${total} qualidades)`;
  return RUN_LABELS[run.status];
}

/** Milissegundos desde a criação do run; `null` se o instante ainda não existe. */
function sinceCreated(run: PipelineRunView, at: number | null): number | null {
  return at === null ? null : at - Date.parse(run.createdAt);
}

/**
 * Etapas do job (criado, primeira qualidade iniciada, última concluída, pronto), contadas da
 * criação. A última concluída só aparece quando todas as qualidades terminaram.
 */
export function timeline(run: PipelineRunView): { label: string; ms: number | null }[] {
  const started = run.renditions.flatMap((r) => (r.startedAt ? [Date.parse(r.startedAt)] : []));
  const finished = run.renditions.flatMap((r) => (r.finishedAt ? [Date.parse(r.finishedAt)] : []));
  const allFinished = run.renditions.length > 0 && finished.length === run.renditions.length;
  return [
    { label: 'Criado', ms: 0 },
    {
      label: 'Primeira qualidade iniciada',
      ms: sinceCreated(run, started.length > 0 ? Math.min(...started) : null),
    },
    {
      label: 'Última qualidade concluída',
      ms: sinceCreated(run, allFinished ? Math.max(...finished) : null),
    },
    {
      label: 'Pronto',
      ms: sinceCreated(run, run.status === 'ready' && run.readyAt ? Date.parse(run.readyAt) : null),
    },
  ];
}

/** Tempo total de um run pronto; `null` nos demais. */
export function totalMs(run: PipelineRunView): number | null {
  return run.status === 'ready' && run.readyAt
    ? Date.parse(run.readyAt) - Date.parse(run.createdAt)
    : null;
}
