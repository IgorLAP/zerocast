'use client';

import type { PipelineRunView } from '@zerocast/contracts';
import { useCallback, useEffect, useState } from 'react';
import { fetchPipelineRun } from '../../lib/api/pipeline';
import { errorMessage, isUnauthenticated } from '../../lib/error-message';

export const POLL_INTERVAL_MS = 1500;
/** Teto da espera entre tentativas depois de erros transitórios seguidos. */
export const MAX_BACKOFF_MS = 30_000;
/** Com erro transitório contínuo por esse tempo, o polling desiste até um `restart`. */
export const GIVE_UP_AFTER_MS = 10 * 60_000;

const ACTIVE_STATUSES: ReadonlySet<PipelineRunView['status']> = new Set(['queued', 'processing']);

export function isActiveRun(run: PipelineRunView): boolean {
  return ACTIVE_STATUSES.has(run.status);
}

interface Snapshot {
  runId: string;
  run: PipelineRunView | null;
  error: string | null;
  /** Erro definitivo, ou erro transitório por tempo demais: o polling parou até um `restart`. */
  stopped: boolean;
  /** Parou depois de desistir de um erro transitório: vale oferecer "tentar de novo". */
  retryable: boolean;
  unauthenticated: boolean;
}

export interface PipelineRunTracking {
  run: PipelineRunView | null;
  error: string | null;
  stopped: boolean;
  retryable: boolean;
  unauthenticated: boolean;
  /** Recomeça a consultar o mesmo run (ex.: 409 devolveu o run já acompanhado). */
  restart: () => void;
}

/** Falha de rede (status 0) ou 5xx: vale tentar de novo na próxima consulta. */
function isTransient(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && (status === 0 || status >= 500);
}

/** Espera depois de `failures` erros transitórios seguidos: 1,5 s, 3 s, 6 s… até 30 s. */
function backoffMs(failures: number): number {
  return Math.min(POLL_INTERVAL_MS * 2 ** (failures - 1), MAX_BACKOFF_MS);
}

/**
 * Acompanha um run: consulta a cada 1500 ms enquanto está na fila ou convertendo.
 * Erros transitórios seguem consultando com espera exponencial (até 30 s) e desistem depois de
 * ~10 min seguidos, para uma aba aberta não invocar a API sem fim; os demais param na hora.
 * Em ambos os casos, só um `restart` volta a consultar.
 */
export function usePipelineRun(runId: string | null): PipelineRunTracking {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [attempt, setAttempt] = useState(0);
  const restart = useCallback(() => {
    // Limpa o erro já: até a nova consulta responder, o run volta a contar como acompanhado.
    setSnapshot(
      (prev) =>
        prev && { ...prev, error: null, stopped: false, retryable: false, unauthenticated: false },
    );
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let failingSince: number | null = null;
    const load = () => {
      fetchPipelineRun(runId).then(
        (run) => {
          if (cancelled) return;
          failures = 0;
          failingSince = null;
          setSnapshot({
            runId,
            run,
            error: null,
            stopped: false,
            retryable: false,
            unauthenticated: false,
          });
          if (isActiveRun(run)) timer = setTimeout(load, POLL_INTERVAL_MS);
        },
        (e: unknown) => {
          if (cancelled) return;
          const transient = isTransient(e);
          failures += 1;
          failingSince ??= Date.now();
          const keepTrying = transient && Date.now() - failingSince < GIVE_UP_AFTER_MS;
          // Mantém o último estado conhecido do run ao lado do erro.
          setSnapshot((prev) => ({
            runId,
            run: prev?.runId === runId ? prev.run : null,
            error: errorMessage(e),
            stopped: !keepTrying,
            retryable: transient && !keepTrying,
            unauthenticated: isUnauthenticated(e),
          }));
          if (keepTrying) timer = setTimeout(load, backoffMs(failures));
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
    retryable: current?.retryable ?? false,
    unauthenticated: current?.unauthenticated ?? false,
    restart,
  };
}
