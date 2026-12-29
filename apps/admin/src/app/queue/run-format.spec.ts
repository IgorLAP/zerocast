import type { PipelineRenditionView, PipelineRunView } from '@zerocast/contracts';
import { clipTitle, isActiveRun, runLabel, seconds, size, timeline, totalMs } from './run-format';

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

describe('runLabel', () => {
  it.each([
    ['queued', 'Na fila'],
    ['processing', 'Convertendo'],
    ['ready', 'Pronto'],
    ['failed', 'Falhou'],
  ] as const)('%s → %s', (status, label) => {
    expect(runLabel(run({ status }))).toBe(label);
  });

  it('master em montagem → Montando', () => {
    expect(runLabel(run({ status: 'processing', assembling: true }))).toBe('Montando');
  });

  it('pronto parcial conta as qualidades concluídas', () => {
    const renditions = NAMES.map((n) => rendition(n, n === '1080p' ? { status: 'failed' } : {}));
    expect(runLabel(run({ renditions }))).toBe('Pronto (3 de 4 qualidades)');
  });
});

describe('formatação', () => {
  it('segundos com uma casa, e "—" sem valor', () => {
    expect(seconds(12_300)).toBe('12,3 s');
    expect(seconds(0)).toBe('0 s');
    expect(seconds(null)).toBe('—');
  });

  it('tamanho em KB abaixo de 1 MB, senão MB', () => {
    expect(size(850_000)).toBe('850 KB');
    expect(size(2_400_000)).toBe('2,4 MB');
    expect(size(null)).toBe('—');
  });

  it('título do clipe pelo catálogo, inclusive aposentado; slug desconhecido fica como veio', () => {
    expect(clipTitle('spring-clip')).toBe('Spring (clipe)');
    expect(clipTitle('sintel-clip')).toBe('Sintel (clipe)');
    expect(clipTitle('nao-existe')).toBe('nao-existe');
  });

  it('ativo só na fila ou convertendo', () => {
    expect(isActiveRun(run({ status: 'queued' }))).toBe(true);
    expect(isActiveRun(run({ status: 'processing' }))).toBe(true);
    expect(isActiveRun(run({ status: 'ready' }))).toBe(false);
    expect(isActiveRun(run({ status: 'failed' }))).toBe(false);
  });
});

describe('timeline e tempo total', () => {
  it('pronto: todas as etapas contadas da criação', () => {
    expect(timeline(run())).toEqual([
      { label: 'Criado', ms: 0 },
      { label: 'Primeira qualidade iniciada', ms: 800 },
      { label: 'Última qualidade concluída', ms: 13_100 },
      { label: 'Pronto', ms: 42_500 },
    ]);
    expect(totalMs(run())).toBe(42_500);
  });

  it('em andamento: etapas ainda sem instante ficam nulas', () => {
    const active = run({
      status: 'processing',
      readyAt: null,
      renditions: [
        rendition('360p'),
        rendition('480p', { status: 'queued', startedAt: null, finishedAt: null }),
      ],
    });
    expect(timeline(active).map((step) => step.ms)).toEqual([0, 800, null, null]);
    expect(totalMs(active)).toBeNull();
  });

  it('sem qualidades, nada iniciado nem concluído', () => {
    expect(timeline(run({ status: 'queued', readyAt: null, renditions: [] }))[2]?.ms).toBeNull();
  });
});
