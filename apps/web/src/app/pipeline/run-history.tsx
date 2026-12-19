'use client';

import { getDemoClip } from '@zerocast/catalog';
import type { PipelineRunView } from '@zerocast/contracts';
import { runLabel } from './run-xray';

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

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
              aria-current={run.id === selectedId ? 'true' : undefined}
              onClick={() => onSelect(run.id)}
            >
              <span>{getDemoClip(run.clipSlug)?.title ?? run.clipSlug}</span>
              {' · '}
              <time dateTime={run.createdAt}>{time.format(new Date(run.createdAt))}</time>
              {' · '}
              <span>{historyLabel(run)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
