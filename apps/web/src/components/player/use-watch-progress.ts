'use client';

import type { WatchProgress } from '@zerocast/contracts';
import { useEffect, useState, type RefObject } from 'react';
import { ApiClientError, apiFetch } from '../../lib/api/client';
import { isInProgress } from '../../lib/progress';
import { hasSessionHint } from '../../lib/session-hint';

const SAVE_INTERVAL_MS = 15_000;

/** Carrega o ponto de retomada e salva o progresso do filme (a cada 15 s, ao pausar e ao sair). Falhas são silenciosas. */
export function useWatchProgress(
  video: RefObject<HTMLVideoElement | null>,
  filmSlug: string | undefined,
) {
  const [resumeAt, setResumeAt] = useState<number | null>(null);

  useEffect(() => {
    const element = video.current;
    if (!element || !filmSlug || !hasSessionHint()) return;

    let active = true;
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    apiFetch<WatchProgress[]>('/me/progress').then(
      (items) => {
        if (!active) return;
        const found = items.find((item) => item.filmSlug === filmSlug);
        setResumeAt(found && isInProgress(found) ? found.positionSeconds : null);
      },
      () => undefined,
    );

    function save(keepalive = false) {
      if (!element || stopped) return;
      const { currentTime, duration } = element;
      if (!(currentTime > 0) || !Number.isFinite(duration)) return;
      apiFetch(`/me/progress/${filmSlug}`, {
        method: 'PUT',
        json: { positionSeconds: currentTime, durationSeconds: duration },
        keepalive,
      }).catch((error: unknown) => {
        if (error instanceof ApiClientError && error.status === 401) stopped = true;
      });
    }

    const stopTimer = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onPlay = () => {
      stopTimer();
      timer = setInterval(() => save(), SAVE_INTERVAL_MS);
    };
    const onPause = () => {
      stopTimer();
      save();
    };
    const onPageHide = () => save(true);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save(true);
    };

    element.addEventListener('play', onPlay);
    element.addEventListener('pause', onPause);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      // Navegação interna não dispara pagehide: salva ao desmontar.
      save(true);
      active = false;
      stopTimer();
      element.removeEventListener('play', onPlay);
      element.removeEventListener('pause', onPause);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [video, filmSlug]);

  return { resumeAt };
}
