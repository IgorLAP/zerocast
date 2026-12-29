import type { PipelineRenditionView, PipelineRunView } from '@zerocast/contracts';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/player/video-player', () => ({
  VideoPlayer: (props: { src: string; poster: string; title: string; filmSlug?: string }) => (
    <div
      data-testid="player"
      data-src={props.src}
      data-poster={props.poster}
      data-title={props.title}
      data-film={props.filmSlug ?? ''}
    />
  ),
}));

import { RunXray, runLabel } from './run-xray';

const NAMES = ['360p', '480p', '720p', '1080p'] as const;

function rendition(
  name: PipelineRenditionView['name'],
  over: Partial<PipelineRenditionView> = {},
): PipelineRenditionView {
  return {
    name,
    status: 'done',
    queuedMs: 800,
    startedAt: '2026-12-19T10:00:00.800Z',
    finishedAt: '2026-12-19T10:00:13.100Z',
    durationMs: 12_300,
    outputBytes: 2_400_000,
    segmentCount: 8,
    error: null,
    ...over,
  };
}

function run(over: Partial<PipelineRunView> = {}): PipelineRunView {
  return {
    id: 'r1',
    clipSlug: 'spring-clip',
    status: 'ready',
    error: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    readyAt: '2026-12-19T10:00:42.500Z',
    renditions: NAMES.map((n) => rendition(n)),
    masterUrlPath: 'm/demo-r1/master.m3u8',
    expired: false,
    assembling: false,
    ...over,
  };
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByRole('rowheader', { name }).closest('tr');
  if (!row) throw new Error(`linha ${name} ausente`);
  return row;
}

describe('runLabel', () => {
  it.each([
    ['queued', 'Na fila'],
    ['processing', 'Convertendo'],
    ['ready', 'Pronto'],
    ['failed', 'Falhou'],
  ] as const)('%s → %s', (status, label) => {
    expect(runLabel(run({ status }))).toBe(label);
  });

  it('convertendo com o master em montagem → Montando', () => {
    expect(runLabel(run({ status: 'processing', readyAt: null, assembling: true }))).toBe(
      'Montando',
    );
  });

  it('pronto parcial conta as qualidades concluídas', () => {
    const renditions = NAMES.map((n) =>
      n === '1080p' ? rendition(n, { status: 'failed', error: 'x' }) : rendition(n),
    );
    expect(runLabel(run({ renditions }))).toBe('Pronto (3 de 4 qualidades)');
  });
});

describe('RunXray', () => {
  beforeEach(() => vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex'));
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('em andamento: uma linha por qualidade com o estado de cada uma', () => {
    render(
      <RunXray
        run={run({
          status: 'processing',
          readyAt: null,
          masterUrlPath: null,
          renditions: [
            rendition('360p'),
            rendition('480p', {
              status: 'processing',
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
            }),
            rendition('720p', {
              status: 'processing',
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
            }),
            rendition('1080p', {
              status: 'queued',
              queuedMs: null,
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
            }),
          ],
        })}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Spring (clipe)')).toBeTruthy();
    expect(within(rowOf('360p')).getByText('Concluída')).toBeTruthy();
    expect(within(rowOf('480p')).getByText('Convertendo')).toBeTruthy();
    expect(within(rowOf('1080p')).getByText('Na fila')).toBeTruthy();
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('qualidade convertendo: cronômetro <zc-status> desde o início, sem fim', () => {
    render(
      <RunXray
        run={run({
          status: 'processing',
          readyAt: null,
          masterUrlPath: null,
          renditions: [
            rendition('360p'),
            rendition('480p', {
              status: 'processing',
              startedAt: '2026-12-19T10:00:01.000Z',
              finishedAt: null,
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
            }),
          ],
        })}
      />,
    );
    const timer = rowOf('480p').querySelector('zc-status');
    expect(timer?.getAttribute('started-at')).toBe('2026-12-19T10:00:01.000Z');
    expect(timer?.hasAttribute('finished-at')).toBe(false);
    // O tempo do cronômetro é aria-hidden: a célula diz em texto que a conversão corre.
    const hidden = within(rowOf('480p')).getByText('em andamento');
    expect(hidden.className).toBe('zc-visually-hidden');
    // A concluída mostra a duração medida, fixa.
    expect(rowOf('360p').querySelector('zc-status')).toBeNull();
    expect(within(rowOf('360p')).getByText('12,3 s')).toBeTruthy();
  });

  it('qualidade que falhou sem fim registrado não deixa cronômetro correndo', () => {
    render(
      <RunXray
        run={run({
          status: 'processing',
          readyAt: null,
          masterUrlPath: null,
          renditions: [
            rendition('360p', { status: 'failed', finishedAt: null, durationMs: null, error: 'x' }),
          ],
        })}
      />,
    );
    expect(rowOf('360p').querySelector('zc-status')).toBeNull();
  });

  it('qualidade na fila não tem cronômetro de conversão', () => {
    render(
      <RunXray
        run={run({
          status: 'queued',
          readyAt: null,
          masterUrlPath: null,
          renditions: [rendition('360p', { status: 'queued', startedAt: null, finishedAt: null })],
        })}
      />,
    );
    expect(rowOf('360p').querySelector('zc-status')).toBeNull();
  });

  it.each(['queued', 'processing'] as const)(
    'run %s: tempo total corre num <zc-status> desde a criação',
    (status) => {
      render(<RunXray run={run({ status, readyAt: null, masterUrlPath: null })} />);
      const total = screen.getByText(/Tempo total/);
      const timer = total.querySelector('zc-status');
      expect(timer?.getAttribute('started-at')).toBe('2026-12-19T10:00:00.000Z');
      expect(timer?.hasAttribute('finished-at')).toBe(false);
      expect(total.textContent).toBe('Tempo total: em andamento');
      expect(within(total).getByText('em andamento').className).toBe('zc-visually-hidden');
    },
  );

  it('run que falhou não mostra tempo total', () => {
    render(<RunXray run={run({ status: 'failed', readyAt: null, masterUrlPath: null })} />);
    expect(screen.queryByText(/Tempo total/)).toBeNull();
  });

  it('pronto: métricas por qualidade, tempo total e o player sem gravar progresso', () => {
    render(<RunXray run={run()} />);
    const row = within(rowOf('720p'));
    expect(row.getByText('0,8 s')).toBeTruthy();
    expect(row.getByText('12,3 s')).toBeTruthy();
    expect(row.getByText('2,4 MB')).toBeTruthy();
    expect(row.getByText('8')).toBeTruthy();
    expect(screen.getByText('Tempo total: 42,5 s')).toBeTruthy();
    const player = screen.getByTestId('player');
    expect(player.getAttribute('data-src')).toBe('https://m.ex/m/demo-r1/master.m3u8');
    expect(player.getAttribute('data-poster')).toBe('https://m.ex/demo/posters/spring-clip.jpg');
    expect(player.getAttribute('data-title')).toBe('Spring (clipe)');
    expect(player.getAttribute('data-film')).toBe('');
  });

  it('pronto parcial: conta as qualidades e mostra o motivo da que falhou', () => {
    render(
      <RunXray
        run={run({
          renditions: [
            rendition('360p'),
            rendition('480p'),
            rendition('720p'),
            rendition('1080p', {
              status: 'failed',
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
              error: 'Tempo esgotado na conversão.',
            }),
          ],
        })}
      />,
    );
    const row = within(rowOf('1080p'));
    expect(row.getByText('Falhou')).toBeTruthy();
    expect(row.getByText('Tempo esgotado na conversão.')).toBeTruthy();
    expect(screen.getByTestId('player')).toBeTruthy();
  });

  it('falhou: motivo em role=alert e sem player', () => {
    render(
      <RunXray
        run={run({
          status: 'failed',
          error: 'Nenhuma qualidade foi convertida.',
          readyAt: null,
          masterUrlPath: null,
        })}
      />,
    );
    expect(screen.getByRole('alert').textContent).toBe('Nenhuma qualidade foi convertida.');
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('falhou sem motivo usa uma mensagem genérica', () => {
    render(<RunXray run={run({ status: 'failed', readyAt: null, masterUrlPath: null })} />);
    expect(screen.getByRole('alert').textContent).toBe('A conversão falhou.');
  });

  it('expirado: avisa que o vídeo foi apagado e não mostra o player', () => {
    render(<RunXray run={run({ expired: true, masterUrlPath: null })} />);
    expect(
      screen.getByText('O vídeo convertido foi apagado; converta de novo para assistir.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('métrica ausente aparece como travessão', () => {
    render(
      <RunXray
        run={run({
          status: 'queued',
          readyAt: null,
          masterUrlPath: null,
          renditions: [
            rendition('360p', {
              status: 'queued',
              queuedMs: null,
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
            }),
          ],
        })}
      />,
    );
    expect(within(rowOf('360p')).getAllByText('—')).toHaveLength(4);
  });

  it('linha do tempo: criado, primeira iniciada, última concluída, pronto e tempo total', () => {
    render(
      <RunXray
        run={run({
          renditions: [
            rendition('360p', { startedAt: '2026-12-19T10:00:01.200Z' }),
            rendition('480p'),
            rendition('720p'),
            rendition('1080p', { finishedAt: '2026-12-19T10:00:40.000Z' }),
          ],
        })}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Linha do tempo' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual([
      'Criado: 0 s',
      'Primeira qualidade iniciada: 0,8 s',
      'Última qualidade concluída: 40 s',
      'Pronto: 42,5 s',
    ]);
    expect(screen.getByText('Tempo total: 42,5 s')).toBeTruthy();
  });

  it('linha do tempo em andamento: etapas ainda não alcançadas ficam com travessão', () => {
    render(
      <RunXray
        run={run({
          status: 'processing',
          readyAt: null,
          masterUrlPath: null,
          renditions: [
            rendition('360p'),
            rendition('480p', {
              status: 'processing',
              finishedAt: null,
              durationMs: null,
              outputBytes: null,
              segmentCount: null,
            }),
          ],
        })}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Linha do tempo' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual([
      'Criado: 0 s',
      'Primeira qualidade iniciada: 0,8 s',
      'Última qualidade concluída: —',
      'Pronto: —',
    ]);
  });

  it('mostra o crédito do clipe com link para a licença', () => {
    render(<RunXray run={run()} />);
    const license = screen.getByRole('link', { name: 'CC BY 4.0' });
    expect(license.getAttribute('href')).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(screen.getByRole('link', { name: 'Spring' }).getAttribute('href')).toBe(
      'https://studio.blender.org/films/spring/',
    );
    expect(
      screen.getByText(/, de Blender Studio \(recortado e convertido\)\. Licença/),
    ).toBeTruthy();
  });

  it('run de clipe aposentado mostra o título e o crédito do clipe, não o slug', () => {
    render(<RunXray run={run({ clipSlug: 'sintel-clip' })} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Sintel (clipe)' })).toBeTruthy();
    expect(screen.queryByText('sintel-clip')).toBeNull();
    expect(screen.getByTestId('player').getAttribute('data-title')).toBe('Sintel (clipe)');
    expect(screen.getByRole('link', { name: 'Sintel' }).getAttribute('href')).toBe(
      'https://durian.blender.org/',
    );
    expect(
      screen.getByText(/, de Blender Foundation \(recortado e convertido\)\. Licença/),
    ).toBeTruthy();
  });

  it('tamanho abaixo de 1 MB aparece em KB', () => {
    render(<RunXray run={run({ renditions: [rendition('360p', { outputBytes: 512_000 })] })} />);
    expect(within(rowOf('360p')).getByText('512 KB')).toBeTruthy();
  });
});
