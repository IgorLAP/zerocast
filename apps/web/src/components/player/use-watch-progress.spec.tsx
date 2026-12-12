import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => {
  class FakeApiError extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
    ) {
      super('x');
    }
  }
  return { apiFetch: vi.fn(), hasSessionHint: vi.fn(), FakeApiError };
});
vi.mock('../../lib/api/client', () => ({
  apiFetch: mock.apiFetch,
  ApiClientError: mock.FakeApiError,
}));
vi.mock('../../lib/session-hint', () => ({ hasSessionHint: mock.hasSessionHint }));

import { useWatchProgress } from './use-watch-progress';

function makeVideo(currentTime = 100, duration = 1000) {
  const video = document.createElement('video');
  Object.defineProperty(video, 'currentTime', { value: currentTime, writable: true });
  Object.defineProperty(video, 'duration', { value: duration, writable: true });
  return video;
}

function setup(video: HTMLVideoElement, slug: string | null = 'sintel') {
  return renderHook(() => useWatchProgress({ current: video }, slug ?? undefined));
}

const puts = () => mock.apiFetch.mock.calls.filter(([, init]) => init?.method === 'PUT');

describe('useWatchProgress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mock.apiFetch.mockReset();
    mock.apiFetch.mockImplementation(async (_p: string, init?: RequestInit) =>
      init?.method === 'PUT' ? undefined : [],
    );
    mock.hasSessionHint.mockReset();
    mock.hasSessionHint.mockReturnValue(true);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('sem filmSlug ou sem dica não faz nada', async () => {
    const video = makeVideo();
    setup(video, null);
    mock.hasSessionHint.mockReturnValue(false);
    setup(video);
    await act(async () => {
      video.dispatchEvent(new Event('play'));
      await vi.advanceTimersByTimeAsync(15000);
      video.dispatchEvent(new Event('pause'));
    });
    expect(mock.apiFetch).not.toHaveBeenCalled();
  });

  it('expõe resumeAt quando há progresso em andamento', async () => {
    mock.apiFetch.mockResolvedValue([
      { filmSlug: 'outro', positionSeconds: 10, durationSeconds: 100, updatedAt: 'x' },
      { filmSlug: 'sintel', positionSeconds: 754, durationSeconds: 1000, updatedAt: 'x' },
    ]);
    const { result } = setup(makeVideo());
    await act(async () => {});
    expect(result.current.resumeAt).toBe(754);
    expect(mock.apiFetch).toHaveBeenCalledWith('/me/progress');
  });

  it('resumeAt fica nulo se já assistiu (95%+) ou se a API falha', async () => {
    mock.apiFetch.mockResolvedValue([
      { filmSlug: 'sintel', positionSeconds: 990, durationSeconds: 1000, updatedAt: 'x' },
    ]);
    const done = setup(makeVideo());
    await act(async () => {});
    expect(done.result.current.resumeAt).toBeNull();
    mock.apiFetch.mockRejectedValue(new Error('rede'));
    const failed = setup(makeVideo());
    await act(async () => {});
    expect(failed.result.current.resumeAt).toBeNull();
  });

  it('salva a cada 15 s de reprodução', async () => {
    const video = makeVideo(120, 1000);
    setup(video);
    await act(async () => {});
    await act(async () => {
      video.dispatchEvent(new Event('play'));
      await vi.advanceTimersByTimeAsync(14000);
    });
    expect(puts()).toHaveLength(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(puts()).toHaveLength(1);
    expect(puts()[0]).toEqual([
      '/me/progress/sintel',
      expect.objectContaining({
        method: 'PUT',
        json: { positionSeconds: 120, durationSeconds: 1000 },
      }),
    ]);
  });

  it('pause salva e interrompe o intervalo; pagehide salva com keepalive', async () => {
    const video = makeVideo();
    setup(video);
    await act(async () => {
      video.dispatchEvent(new Event('play'));
      video.dispatchEvent(new Event('pause'));
      await vi.advanceTimersByTimeAsync(45000);
    });
    expect(puts()).toHaveLength(1);
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(puts()).toHaveLength(2);
    expect(puts()[1]?.[1]).toEqual(expect.objectContaining({ keepalive: true }));
  });

  it('salva ao desmontar (navegação interna) e ao ocultar a página', async () => {
    const video = makeVideo();
    const { unmount } = setup(video);
    await act(async () => {
      video.dispatchEvent(new Event('play'));
    });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(puts()).toHaveLength(1);
    expect(puts()[0]?.[1]).toEqual(expect.objectContaining({ keepalive: true }));
    unmount();
    expect(puts()).toHaveLength(2);
    expect(puts()[1]?.[1]).toEqual(expect.objectContaining({ keepalive: true }));
    vi.restoreAllMocks();
  });

  it('não salva com currentTime 0 ou duração não finita', async () => {
    const zero = makeVideo(0, 1000);
    setup(zero);
    const live = makeVideo(10, Number.NaN);
    setup(live);
    await act(async () => {
      zero.dispatchEvent(new Event('pause'));
      live.dispatchEvent(new Event('pause'));
    });
    expect(puts()).toHaveLength(0);
  });

  it('PUT rejeitado é engolido e o próximo intervalo tenta de novo', async () => {
    mock.apiFetch.mockImplementation(async (_p: string, init?: RequestInit) => {
      if (init?.method === 'PUT') throw new mock.FakeApiError(500, 'internal');
      return [];
    });
    const video = makeVideo();
    setup(video);
    await act(async () => {
      video.dispatchEvent(new Event('play'));
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(puts()).toHaveLength(2);
  });

  it('401 para de tentar', async () => {
    mock.apiFetch.mockImplementation(async (_p: string, init?: RequestInit) => {
      if (init?.method === 'PUT') throw new mock.FakeApiError(401, 'unauthenticated');
      return [];
    });
    const video = makeVideo();
    setup(video);
    await act(async () => {
      video.dispatchEvent(new Event('play'));
      await vi.advanceTimersByTimeAsync(60000);
      video.dispatchEvent(new Event('pause'));
    });
    expect(puts()).toHaveLength(1);
  });
});
