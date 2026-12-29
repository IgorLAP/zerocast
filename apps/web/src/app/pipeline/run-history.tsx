'use client';

import { findDemoClip } from '@zerocast/catalog';
import type { PipelineRunView } from '@zerocast/contracts';
import { isActiveRun } from './use-pipeline-run';
import { runLabel } from './run-xray';

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** Horário do run no fuso do navegador; a janela de 24 h atravessa a virada do dia. */
export function runTime(at: Date, now: Date): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(at, now)) return time.format(at);
  if (sameDay(at, yesterday)) return `ontem, ${time.format(at)}`;
  return `${day.format(at)}, ${time.format(at)}`;
}

/**
 * Junta a lista do servidor com a local. A do servidor vale, mas um run local mais novo que
 * ela ainda não devolveu (criado enquanto a consulta estava no ar) continua no topo.
 */
export function mergeRuns(server: PipelineRunView[], local: PipelineRunView[]): PipelineRunView[] {
  const ids = new Set(server.map((r) => r.id));
  const newest = server[0]?.createdAt;
  const fresh = local.filter(
    (r) => !ids.has(r.id) && (newest ? r.createdAt > newest : isActiveRun(r)),
  );
  return [...fresh, ...server];
}

/** Estado do run na lista: o do raio-x, com "Expirado" quando o vídeo pronto já foi apagado. */
function historyLabel(run: PipelineRunView): string {
  return run.status === 'ready' && run.expired ? 'Expirado' : runLabel(run);
}

interface RunHistoryProps {
  runs: PipelineRunView[];
  selectedId: string | null;
  onSelect: (runId: string) => void;
}

/** Conversões da conta nas últimas 24 h; escolher uma leva o raio-x para ela. */
export function RunHistory({ runs, selectedId, onSelect }: RunHistoryProps) {
  return (
    <section className="run-history" aria-labelledby="run-history-title">
      <h2 id="run-history-title">Suas conversões</h2>
      <ul>
        {runs.map((run) => (
          <li key={run.id}>
            <button
              type="button"
              className="zc-button"
              aria-current={run.id === selectedId ? 'true' : undefined}
              onClick={() => onSelect(run.id)}
            >
              <span>{findDemoClip(run.clipSlug)?.title ?? run.clipSlug}</span>
              {' · '}
              <time dateTime={run.createdAt}>{runTime(new Date(run.createdAt), new Date())}</time>
              {' · '}
              <span>{historyLabel(run)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
