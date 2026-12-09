import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: string, data: unknown) => void;

const mock = vi.hoisted(() => {
  const instances: Array<{ handlers: Record<string, Handler>; currentLevel: number }> = [];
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
    constructor() {
      instances.push(this);
    }
  }
  return { FakeHls, instances };
});
vi.mock('hls.js', () => ({ default: mock.FakeHls }));

const progress = vi.hoisted(() => ({ resumeAt: null as number | null, slugs: [] as unknown[] }));
vi.mock('./use-watch-progress', () => ({
  useWatchProgress: (_video: unknown, slug: unknown) => {
    progress.slugs.push(slug);
    return { resumeAt: progress.resumeAt };
  },
}));

function inst(index: number) {
  const instance = mock.instances[index];
  if (!instance) throw new Error(`sem instância Hls #${index}`);
  return instance;
}

import { VideoPlayer } from './video-player';

const SRC = 'https://m.ex/sintel/master.m3u8';
const subtitles = [
  { src: 'https://m.ex/sintel/pt.vtt', lang: 'pt-BR', label: 'Português', default: true },
  { src: 'https://m.ex/sintel/en.vtt', lang: 'en', label: 'English' },
];

const fakeTrack = { mode: 'showing' as TextTrackMode };

function renderPlayer() {
  render(
    <VideoPlayer src={SRC} poster="https://m.ex/p.jpg" title="Sintel" subtitles={subtitles} />,
  );
  return {
    player: screen.getByTestId('player'),
    video: document.querySelector('video') as HTMLVideoElement,
  };
}

const emit = (event: string, data: unknown) => act(() => inst(0).handlers[event]?.('', data));

describe('VideoPlayer', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    mock.instances.length = 0;
    progress.resumeAt = null;
    progress.slugs.length = 0;
    mock.FakeHls.isSupported.mockReturnValue(true);
    fakeTrack.mode = 'showing';
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
    Object.defineProperty(HTMLTrackElement.prototype, 'track', {
      configurable: true,
      get: () => fakeTrack,
    });
  });

  it('renderiza o vídeo acessível com atributos corretos', () => {
    const { video, player } = renderPlayer();
    expect(player.getAttribute('tabindex')).toBe('0');
    expect(video.getAttribute('aria-label')).toBe('Sintel');
    expect(video.controls).toBe(true);
    expect(video.getAttribute('crossorigin')).toBe('anonymous');
    expect(video.getAttribute('preload')).toBe('metadata');
    expect(video.getAttribute('poster')).toBe('https://m.ex/p.jpg');
    expect(video.hasAttribute('playsinline')).toBe(true);
  });

  it('renderiza um track por legenda, default só na marcada', () => {
    renderPlayer();
    const tracks = document.querySelectorAll('track');
    expect(tracks).toHaveLength(2);
    expect(tracks[0]!.getAttribute('kind')).toBe('subtitles');
    expect(tracks[0]!.getAttribute('srclang')).toBe('pt-BR');
    expect(tracks[0]!.getAttribute('label')).toBe('Português');
    expect(tracks[0]!.default).toBe(true);
    expect(tracks[1]!.getAttribute('srclang')).toBe('en');
    expect(tracks[1]!.default).toBe(false);
  });

  it('seletor Qualidade lista Automática e os níveis; escolher ajusta o nível', () => {
    renderPlayer();
    emit('hlsManifestParsed', {
      levels: [
        { width: 640, height: 272, bitrate: 500_000 },
        { width: 1280, height: 546, bitrate: 2_000_000 },
      ],
    });
    const select = screen.getByLabelText('Qualidade') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      'Automática',
      '720p',
      '360p',
    ]);
    fireEvent.change(select, { target: { value: '1' } });
    expect(inst(0).currentLevel).toBe(1);
    fireEvent.change(select, { target: { value: 'auto' } });
    expect(inst(0).currentLevel).toBe(-1);
  });

  it('esconde o seletor enquanto não há níveis', () => {
    renderPlayer();
    expect(screen.queryByLabelText('Qualidade')).toBeNull();
  });

  it('mostra alerta de rede em erro fatal e ignora erro não fatal', () => {
    renderPlayer();
    emit('hlsError', { fatal: false, type: 'networkError' });
    expect(screen.queryByRole('alert')).toBeNull();
    emit('hlsError', { fatal: true, type: 'networkError' });
    expect(screen.getByRole('alert').textContent).toBe(
      'Não foi possível carregar o vídeo. Verifique sua conexão e tente novamente.',
    );
  });

  it('mostra alerta de mídia só no segundo erro fatal de mídia', () => {
    renderPlayer();
    emit('hlsError', { fatal: true, type: 'mediaError' });
    expect(screen.queryByRole('alert')).toBeNull();
    emit('hlsError', { fatal: true, type: 'mediaError' });
    expect(screen.getByRole('alert').textContent).toBe('Ocorreu um erro na reprodução do vídeo.');
  });

  it('nativo: video.src e sem seletor', () => {
    mock.FakeHls.isSupported.mockReturnValue(false);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    const { video } = renderPlayer();
    expect(video.src).toBe(SRC);
    expect(screen.queryByLabelText('Qualidade')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sem suporte: alerta unsupported', () => {
    mock.FakeHls.isSupported.mockReturnValue(false);
    renderPlayer();
    expect(screen.getByRole('alert').textContent).toBe(
      'Seu navegador não suporta a reprodução deste vídeo.',
    );
  });

  it('ArrowRight avança 5 s e ArrowLeft volta 5 s (sem passar de 0)', () => {
    const { player, video } = renderPlayer();
    video.currentTime = 10;
    const event = fireEvent.keyDown(player, { key: 'ArrowRight' });
    expect(video.currentTime).toBe(15);
    expect(event).toBe(false); // preventDefault chamado
    fireEvent.keyDown(player, { key: 'ArrowLeft' });
    expect(video.currentTime).toBe(10);
    video.currentTime = 2;
    fireEvent.keyDown(player, { key: 'ArrowLeft' });
    expect(video.currentTime).toBe(0);
  });

  it('m alterna mudo', () => {
    const { player, video } = renderPlayer();
    fireEvent.keyDown(player, { key: 'm' });
    expect(video.muted).toBe(true);
    fireEvent.keyDown(player, { key: 'M' });
    expect(video.muted).toBe(false);
  });

  it('Espaço e k alternam play/pause', () => {
    const { player, video } = renderPlayer();
    const paused = vi.spyOn(video, 'paused', 'get');
    paused.mockReturnValue(true);
    fireEvent.keyDown(player, { key: ' ' });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    paused.mockReturnValue(false);
    fireEvent.keyDown(player, { key: 'k' });
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1);
  });

  it('f entra e sai da tela cheia', () => {
    const { player, video } = renderPlayer();
    const request = vi.fn(() => Promise.resolve());
    const exit = vi.fn(() => Promise.resolve());
    video.requestFullscreen = request;
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    fireEvent.keyDown(player, { key: 'f' });
    expect(request).toHaveBeenCalled();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: video });
    fireEvent.keyDown(player, { key: 'f' });
    expect(exit).toHaveBeenCalled();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
  });

  it('f: sem requestFullscreen usa webkitEnterFullscreen; sem nada, não quebra', () => {
    const { player, video } = renderPlayer();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    Object.defineProperty(video, 'requestFullscreen', { configurable: true, value: undefined });
    const webkit = vi.fn();
    Object.defineProperty(video, 'webkitEnterFullscreen', { configurable: true, value: webkit });
    fireEvent.keyDown(player, { key: 'f' });
    expect(webkit).toHaveBeenCalled();
    Object.defineProperty(video, 'webkitEnterFullscreen', { configurable: true, value: undefined });
    expect(() => fireEvent.keyDown(player, { key: 'f' })).not.toThrow();
  });

  it('f: rejeição da tela cheia é ignorada', async () => {
    const { player, video } = renderPlayer();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    video.requestFullscreen = vi.fn(() => Promise.reject(new Error('negado')));
    fireEvent.keyDown(player, { key: 'f' });
    await Promise.resolve();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: video });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: vi.fn(() => Promise.reject(new Error('negado'))),
    });
    fireEvent.keyDown(player, { key: 'f' });
    await Promise.resolve();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
  });

  it('o contêiner é uma região com nome acessível e atalhos declarados', () => {
    renderPlayer();
    const region = screen.getByRole('region', { name: 'Player: Sintel' });
    expect(region).toBe(screen.getByTestId('player'));
    expect(region.getAttribute('aria-keyshortcuts')).toBe('Space k ArrowLeft ArrowRight m f c');
  });

  it('c alterna a legenda padrão entre showing e hidden', () => {
    const { player } = renderPlayer();
    fireEvent.keyDown(player, { key: 'c' });
    expect(fakeTrack.mode).toBe('hidden');
    fireEvent.keyDown(player, { key: 'c' });
    expect(fakeTrack.mode).toBe('showing');
  });

  it('ignora teclas não tratadas, modificadores e eventos de controles internos', () => {
    const { player, video } = renderPlayer();
    video.currentTime = 10;
    expect(fireEvent.keyDown(player, { key: 'x' })).toBe(true);
    fireEvent.keyDown(player, { key: 'ArrowRight', ctrlKey: true });
    expect(video.currentTime).toBe(10);
  });

  it('não intercepta teclas vindas do seletor de qualidade', () => {
    const { player, video } = renderPlayer();
    emit('hlsManifestParsed', { levels: [{ width: 640, height: 272, bitrate: 1 }] });
    video.currentTime = 10;
    const select = screen.getByLabelText('Qualidade');
    expect(player.contains(select)).toBe(true);
    fireEvent.keyDown(select, { key: 'ArrowRight' });
    expect(video.currentTime).toBe(10);
  });

  it('c sem legenda padrão não quebra', () => {
    render(<VideoPlayer src={SRC} poster="p" title="T" subtitles={[]} />);
    expect(() => fireEvent.keyDown(screen.getByTestId('player'), { key: 'c' })).not.toThrow();
  });

  it('sem retomada não mostra aviso', () => {
    renderPlayer();
    expect(screen.queryByText(/Continuando de/)).toBeNull();
  });

  it('com resumeAt mostra o aviso, posiciona nos metadados e "Começar do início" volta a 0', () => {
    progress.resumeAt = 754;
    const { video } = renderPlayer();
    expect(screen.getByText('Continuando de 12:34')).toBeTruthy();
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.currentTime).toBe(754);
    fireEvent.click(screen.getByRole('button', { name: 'Começar do início' }));
    expect(video.currentTime).toBe(0);
    expect(screen.queryByText(/Continuando de/)).toBeNull();
  });

  it('com metadados já carregados posiciona imediatamente, uma só vez', () => {
    progress.resumeAt = 754;
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 1,
    });
    const { video } = renderPlayer();
    expect(video.currentTime).toBe(754);
    video.currentTime = 30;
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.currentTime).toBe(30);
    Reflect.deleteProperty(HTMLMediaElement.prototype, 'readyState');
  });

  it('"Começar do início" cancela a retomada pendente', () => {
    progress.resumeAt = 754;
    const { video } = renderPlayer();
    fireEvent.click(screen.getByRole('button', { name: 'Começar do início' }));
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.currentTime).toBe(0);
  });

  it('repassa filmSlug ao hook', () => {
    render(<VideoPlayer src={SRC} poster="p" title="T" subtitles={[]} filmSlug="sintel" />);
    expect(progress.slugs).toContain('sintel');
  });
});
