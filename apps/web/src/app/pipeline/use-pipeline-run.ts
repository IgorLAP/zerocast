'use client';

import type { PipelineRunView } from '@zerocast/contracts';
import { useEffect, useState } from 'react';
import { fetchPipelineRun } from '../../lib/api/pipeline';
import { errorMessage } from '../../lib/error-message';

export const POLL_INTERVAL_MS = 1500;

const ACTIVE_STATUSES: ReadonlySet<PipelineRunView['status']> = new Set(['queued', 'processing']);

export function isActiveRun(run: PipelineRunView): boolean {
  return ACTIVE_STATUSES.has(run.status);
}

interface Snapshot {
  runId: string;
  run: PipelineRunView | null;
  error: string | null;
}

/** Acompanha um run: consulta a cada 1500 ms enquanto está na fila ou convertendo. */
export function usePipelineRun(runId: string | null): {
  run: PipelineRunView | null;
  error: string | null;
} {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      fetchPipelineRun(runId).then(
        (run) => {
          if (cancelled) return;
          setSnapshot({ runId, run, error: null });
          if (isActiveRun(run)) timer = setTimeout(load, POLL_INTERVAL_MS);
        },
        (e: unknown) => {
          if (cancelled) return;
          // Mantém o último estado conhecido do run ao lado do erro.
          setSnapshot((prev) => ({
            runId,
            run: prev?.runId === runId ? prev.run : null,
            error: errorMessage(e),
          }));
        },
      );
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [runId]);

  // Um snapshot de outro run (troca de runId) não vale para o atual.
  if (!runId || snapshot?.runId !== runId) return { run: null, error: null };
  return { run: snapshot.run, error: snapshot.error };
}
