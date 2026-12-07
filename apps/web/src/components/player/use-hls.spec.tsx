import { act, renderHook } from '@testing-library/react';
import type { RefObject } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: string, data: unknown) => void;

const mock = vi.hoisted(() => {
  const instances: Array<{
    handlers: Record<string, Handler>;
    config: unknown;
    currentLevel: number;
    loadSource: ReturnType<typeof vi.fn>;
    attachMedia: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    recoverMediaError: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
  }> = [];
  class FakeHls {
    static isSupported = vi.fn(() => true);
    static Events = { MANIFEST_PARSED: 'hlsManifestParsed', ERROR: 'hlsError' };
    static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' };
    handlers: Record<string, Handler> = {};
    currentLevel = -1;
    loadSource = vi.fn();
    attachMedia = vi.fn();
    destroy = vi.fn();
    recoverMediaError = vi.fn();
    on = vi.fn((event: string, handler: Handler) => {
      this.handlers[event] = handler;
    });
    constructor(public config: unknown) {
      instances.push(this);
    }
  }
  return { FakeHls, instances };
});
vi.mock('hls.js', () => ({ default: mock.FakeHls }));

function inst(index: number) {
  const instance = mock.instances[index];
  if (!instance) throw new Error(`sem instância Hls #${index}`);
  return instance;
}

import { useHls } from './use-hls';

const emit = (index: number, event: string, data: unknown) =>
  act(() => inst(index).handlers[event]?.('', data));

function setup(src = 'https://m.ex/a.m3u8') {
  const video = document.createElement('video');
  const ref = { current: video } as RefObject<HTMLVideoElement | null>;
  const hook = renderHook(({ s }) => useHls(ref, s), { initialProps: { s: src } });
  return { video, hook };
}

describe('useHls', () => {
  beforeEach(() => {
    mock.instances.length = 0;
    mock.FakeHls.isSupported.mockReturnValue(true);
  });

  it('cria Hls com HLS_CONFIG, carrega a fonte e anexa o vídeo', () => {
    const { video } = setup();
    const hls = inst(0);
    expect(hls.config).toEqual({
      capLevelToPlayerSize: true,
      maxBufferLength: 30,
      maxMaxBufferLength: 60,
      startLevel: -1,
    });
    expect(hls.loadSource).toHaveBeenCalledWith('https://m.ex/a.m3u8');
    expect(hls.attachMedia).toHaveBeenCalledWith(video);
  });

  it('expõe os níveis em ordem decrescente com rótulo pela largura', () => {
    const { hook } = setup();
    emit(0, 'hlsManifestParsed', {
      levels: [
        { width: 640, height: 272, bitrate: 500_000 },
        { width: 1280, height: 546, bitrate: 2_000_000 },
      ],
    });
    expect(hook.result.current.levels.map((l) => l.label)).toEqual(['720p', '360p']);
    expect(hook.result.current.levels[0]).toMatchObject({ index: 1, height: 546 });
  });

  it('setLevel ajusta hls.currentLevel; auto vira -1', () => {
    const { hook } = setup();
    act(() => hook.result.current.setLevel(1));
    expect(inst(0).currentLevel).toBe(1);
    expect(hook.result.current.currentLevel).toBe(1);
    act(() => hook.result.current.setLevel('auto'));
    expect(inst(0).currentLevel).toBe(-1);
    expect(hook.result.current.currentLevel).toBe('auto');
  });

  it('erro fatal de rede vira network; não fatal é ignorado', () => {
    const { hook } = setup();
    emit(0, 'hlsError', { fatal: false, type: 'networkError' });
    expect(hook.result.current.error).toBeNull();
    emit(0, 'hlsError', { fatal: true, type: 'networkError' });
    expect(hook.result.current.error).toEqual({
      kind: 'network',
      message: 'Não foi possível carregar o vídeo. Verifique sua conexão e tente novamente.',
    });
  });

  it('erro fatal de mídia: recupera uma vez, depois reporta', () => {
    const { hook } = setup();
    emit(0, 'hlsError', { fatal: true, type: 'mediaError' });
    expect(inst(0).recoverMediaError).toHaveBeenCalledTimes(1);
    expect(hook.result.current.error).toBeNull();
    emit(0, 'hlsError', { fatal: true, type: 'mediaError' });
    expect(inst(0).recoverMediaError).toHaveBeenCalledTimes(1);
    expect(hook.result.current.error?.kind).toBe('media');
  });

  it('erro fatal de outro tipo vira media', () => {
    const { hook } = setup();
    emit(0, 'hlsError', { fatal: true, type: 'otherError' });
    expect(hook.result.current.error?.kind).toBe('media');
  });

  it('nativo: usa video.src quando Hls não é suportado mas o navegador toca HLS', () => {
    mock.FakeHls.isSupported.mockReturnValue(false);
    const video = document.createElement('video');
    video.canPlayType = vi.fn((): CanPlayTypeResult => 'maybe');
    const ref = { current: video } as RefObject<HTMLVideoElement | null>;
    const { result } = renderHook(() => useHls(ref, 'https://m.ex/a.m3u8'));
    expect(video.src).toBe('https://m.ex/a.m3u8');
    expect(result.current.levels).toEqual([]);
    expect(result.current.error).toBeNull();
    act(() => result.current.setLevel(1));
    expect(mock.instances).toHaveLength(0);
  });

  it('nativo: erro do vídeo vira network (códigos 2 e 4) ou media (outros)', () => {
    mock.FakeHls.isSupported.mockReturnValue(false);
    const video = document.createElement('video');
    video.canPlayType = vi.fn((): CanPlayTypeResult => 'maybe');
    const ref = { current: video } as RefObject<HTMLVideoElement | null>;
    const { result } = renderHook(() => useHls(ref, 'https://m.ex/a.m3u8'));
    const fail = (code: number) => {
      Object.defineProperty(video, 'error', { configurable: true, value: { code } });
      act(() => {
        video.dispatchEvent(new Event('error'));
      });
    };
    fail(4);
    expect(result.current.error?.kind).toBe('network');
    fail(2);
    expect(result.current.error?.kind).toBe('network');
    fail(3);
    expect(result.current.error?.kind).toBe('media');
  });

  it('nativo: unmount remove o listener e o src', () => {
    mock.FakeHls.isSupported.mockReturnValue(false);
    const video = document.createElement('video');
    video.canPlayType = vi.fn((): CanPlayTypeResult => 'maybe');
    video.load = vi.fn();
    const remove = vi.spyOn(video, 'removeEventListener');
    const ref = { current: video } as RefObject<HTMLVideoElement | null>;
    const { unmount } = renderHook(() => useHls(ref, 'https://m.ex/a.m3u8'));
    unmount();
    expect(remove).toHaveBeenCalledWith('error', expect.any(Function));
    expect(video.hasAttribute('src')).toBe(false);
    expect(video.load).toHaveBeenCalled();
  });

  it('sem suporte algum: erro unsupported', () => {
    mock.FakeHls.isSupported.mockReturnValue(false);
    const video = document.createElement('video');
    video.canPlayType = vi.fn((): CanPlayTypeResult => '');
    const ref = { current: video } as RefObject<HTMLVideoElement | null>;
    const { result } = renderHook(() => useHls(ref, 'https://m.ex/a.m3u8'));
    expect(result.current.error).toEqual({
      kind: 'unsupported',
      message: 'Seu navegador não suporta a reprodução deste vídeo.',
    });
  });

  it('não faz nada quando o ref está vazio', () => {
    const ref = { current: null } as RefObject<HTMLVideoElement | null>;
    renderHook(() => useHls(ref, 'x'));
    expect(mock.instances).toHaveLength(0);
  });

  it('destroi a instância no unmount e ao trocar src', () => {
    const { hook } = setup('https://m.ex/a.m3u8');
    hook.rerender({ s: 'https://m.ex/b.m3u8' });
    expect(inst(0).destroy).toHaveBeenCalledTimes(1);
    expect(mock.instances).toHaveLength(2);
    expect(inst(1).loadSource).toHaveBeenCalledWith('https://m.ex/b.m3u8');
    hook.unmount();
    expect(inst(1).destroy).toHaveBeenCalledTimes(1);
  });
});
