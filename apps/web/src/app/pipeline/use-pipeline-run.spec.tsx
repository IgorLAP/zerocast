import type { PipelineRunView } from '@zerocast/contracts';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchPipelineRun = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/pipeline', () => ({ fetchPipelineRun }));

import { usePipelineRun } from './use-pipeline-run';

function view(status: PipelineRunView['status']): PipelineRunView {
  return {
    id: 'r1',
    clipSlug: 'sintel-clip',
    status,
    error: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    readyAt: null,
    renditions: [],
    masterUrlPath: null,
    expired: false,
    assembling: false,
  };
}

/** Deixa as promessas resolvidas do mock chegarem ao estado. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('usePipelineRun', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchPipelineRun.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('sem runId não busca nada', async () => {
    const { result } = renderHook(() => usePipelineRun(null));
    await flush();
    expect(result.current).toMatchObject({
      run: null,
      error: null,
      stopped: false,
      unauthenticated: false,
    });
    expect(fetchPipelineRun).not.toHaveBeenCalled();
  });

  it('consulta a cada 1500 ms enquanto ativo e para no estado final', async () => {
    fetchPipelineRun
      .mockResolvedValueOnce(view('queued'))
      .mockResolvedValueOnce(view('processing'))
      .mockResolvedValueOnce(view('ready'));
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(fetchPipelineRun).toHaveBeenCalledWith('r1');
    expect(result.current.run?.status).toBe('queued');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(2);
    expect(result.current.run?.status).toBe('processing');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.run?.status).toBe('ready');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(3);
  });

  it('para de consultar ao desmontar', async () => {
    fetchPipelineRun.mockResolvedValue(view('processing'));
    const { unmount } = renderHook(() => usePipelineRun('r1'));
    await flush();
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(1);
  });

  it('erro definitivo (404) vira mensagem e encerra o polling', async () => {
    fetchPipelineRun.mockRejectedValue({ status: 404, code: 'not_found', message: 'Sumiu.' });
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(result.current).toMatchObject({
      run: null,
      error: 'Sumiu.',
      stopped: true,
      unauthenticated: false,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(1);
  });

  it('erro no meio do polling mantém o último estado conhecido', async () => {
    fetchPipelineRun
      .mockResolvedValueOnce(view('processing'))
      .mockRejectedValueOnce({ status: 0, code: 'internal', message: 'Sem rede.' });
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.run?.status).toBe('processing');
    expect(result.current.error).toBe('Sem rede.');
    expect(result.current.stopped).toBe(false);
  });

  it('erro transitório (rede ou 5xx) segue consultando e se recupera', async () => {
    fetchPipelineRun
      .mockRejectedValueOnce({ status: 0, code: 'internal', message: 'Sem rede.' })
      .mockRejectedValueOnce({ status: 502, code: 'internal', message: 'Fora do ar.' })
      .mockResolvedValueOnce(view('processing'))
      .mockResolvedValueOnce(view('ready'));
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(result.current.error).toBe('Sem rede.');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.error).toBe('Fora do ar.');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(result.current).toMatchObject({ error: null, stopped: false });
    expect(result.current.run?.status).toBe('processing');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.run?.status).toBe('ready');
    expect(fetchPipelineRun).toHaveBeenCalledTimes(4);
  });

  it('erros transitórios seguidos esperam em dobro a cada vez, até 30 s', async () => {
    fetchPipelineRun.mockRejectedValue({ status: 502, code: 'internal', message: 'Fora do ar.' });
    renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(fetchPipelineRun).toHaveBeenCalledTimes(1);
    let calls = 1;
    for (const delay of [1500, 3000, 6000, 12_000, 24_000, 30_000, 30_000]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay - 1);
      });
      expect(fetchPipelineRun).toHaveBeenCalledTimes(calls);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      calls += 1;
      expect(fetchPipelineRun).toHaveBeenCalledTimes(calls);
    }
  });

  it('um sucesso no meio volta o intervalo para 1500 ms', async () => {
    fetchPipelineRun
      .mockRejectedValueOnce({ status: 502, code: 'internal', message: 'Fora do ar.' })
      .mockRejectedValueOnce({ status: 502, code: 'internal', message: 'Fora do ar.' })
      .mockResolvedValueOnce(view('processing'))
      .mockRejectedValueOnce({ status: 502, code: 'internal', message: 'Fora do ar.' })
      .mockResolvedValue(view('processing'));
    renderHook(() => usePipelineRun('r1'));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500 + 3000);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(4);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(5);
  });

  it('desiste depois de ~10 min de erro contínuo e retoma com restart', async () => {
    fetchPipelineRun.mockRejectedValue({ status: 502, code: 'internal', message: 'Fora do ar.' });
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(result.current.retryable).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9 * 60_000);
    });
    expect(result.current).toMatchObject({ stopped: false, retryable: false });
    // As tentativas seguem a cada 30 s; a primeira depois dos 10 min desiste.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000);
    });
    expect(result.current).toMatchObject({ error: 'Fora do ar.', stopped: true, retryable: true });
    const calls = fetchPipelineRun.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(calls);

    fetchPipelineRun.mockResolvedValue(view('ready'));
    act(() => result.current.restart());
    await flush();
    expect(fetchPipelineRun).toHaveBeenCalledTimes(calls + 1);
    expect(result.current).toMatchObject({ error: null, stopped: false, retryable: false });
    expect(result.current.run?.status).toBe('ready');
  });

  it('401 encerra o polling e sinaliza sessão expirada', async () => {
    fetchPipelineRun.mockRejectedValue({ status: 401, code: 'unauthenticated', message: 'Entre.' });
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(result.current).toMatchObject({ stopped: true, unauthenticated: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchPipelineRun).toHaveBeenCalledTimes(1);
  });

  it('restart retoma o polling do mesmo run depois de parar', async () => {
    fetchPipelineRun
      .mockRejectedValueOnce({ status: 404, code: 'not_found', message: 'Sumiu.' })
      .mockResolvedValueOnce(view('processing'))
      .mockResolvedValueOnce(view('ready'));
    const { result } = renderHook(() => usePipelineRun('r1'));
    await flush();
    expect(result.current.stopped).toBe(true);
    act(() => result.current.restart());
    await flush();
    expect(result.current).toMatchObject({ error: null, stopped: false });
    expect(result.current.run?.status).toBe('processing');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(result.current.run?.status).toBe('ready');
    expect(fetchPipelineRun).toHaveBeenCalledTimes(3);
  });

  it('trocar de runId descarta o run anterior', async () => {
    fetchPipelineRun.mockResolvedValueOnce(view('ready'));
    const { result, rerender } = renderHook(({ id }) => usePipelineRun(id), {
      initialProps: { id: 'r1' },
    });
    await flush();
    expect(result.current.run?.id).toBe('r1');
    fetchPipelineRun.mockReturnValueOnce(new Promise(() => undefined));
    rerender({ id: 'r2' });
    expect(result.current.run).toBeNull();
    expect(fetchPipelineRun).toHaveBeenLastCalledWith('r2');
  });
});
