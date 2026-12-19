'use client';

import type { PipelineRunView } from '@zerocast/contracts';
import { useCallback, useEffect, useState } from 'react';
import { fetchPipelineRun } from '../../lib/api/pipeline';
import { errorMessage, isUnauthenticated } from '../../lib/error-message';

export const POLL_INTERVAL_MS = 1500;

const ACTIVE_STATUSES: ReadonlySet<PipelineRunView['status']> = new Set(['queued', 'processing']);

export function isActiveRun(run: PipelineRunView): boolean {
  return ACTIVE_STATUSES.has(run.status);
}

interface Snapshot {
  runId: string;
  run: PipelineRunView | null;
  error: string | null;
  /** Erro definitivo: o polling parou até um `restart`. */
  stopped: boolean;
  unauthenticated: boolean;
}

export interface PipelineRunTracking {
  run: PipelineRunView | null;
  error: string | null;
  stopped: boolean;
  unauthenticated: boolean;
  /** Recomeça a consultar o mesmo run (ex.: 409 devolveu o run já acompanhado). */
  restart: () => void;
}

/** Falha de rede (status 0) ou 5xx: vale tentar de novo na próxima consulta. */
function isTransient(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && (status === 0 || status >= 500);
}

/**
 * Acompanha um run: consulta a cada 1500 ms enquanto está na fila ou convertendo.
 * Erros transitórios seguem consultando; os demais param até um `restart`.
 */
export function usePipelineRun(runId: string | null): PipelineRunTracking {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [attempt, setAttempt] = useState(0);
  const restart = useCallback(() => {
    // Limpa o erro já: até a nova consulta responder, o run volta a contar como acompanhado.
    setSnapshot((prev) => prev && { ...prev, error: null, stopped: false, unauthenticated: false });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      fetchPipelineRun(runId).then(
        (run) => {
          if (cancelled) return;
          setSnapshot({ runId, run, error: null, stopped: false, unauthenticated: false });
          if (isActiveRun(run)) timer = setTimeout(load, POLL_INTERVAL_MS);
        },
        (e: unknown) => {
          if (cancelled) return;
          const transient = isTransient(e);
          // Mantém o último estado conhecido do run ao lado do erro.
          setSnapshot((prev) => ({
            runId,
            run: prev?.runId === runId ? prev.run : null,
            error: errorMessage(e),
            stopped: !transient,
            unauthenticated: isUnauthenticated(e),
          }));
          if (transient) timer = setTimeout(load, POLL_INTERVAL_MS);
        },
      );
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [runId, attempt]);

  // Um snapshot de outro run (troca de runId) não vale para o atual.
  const current = runId !== null && snapshot?.runId === runId ? snapshot : null;
  return {
    run: current?.run ?? null,
    error: current?.error ?? null,
    stopped: current?.stopped ?? false,
    unauthenticated: current?.unauthenticated ?? false,
    restart,
  };
}
