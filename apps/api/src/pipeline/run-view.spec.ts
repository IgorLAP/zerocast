import type { pipelineRenditions, pipelineRuns } from '@zerocast/db';
import { toRunView } from './run-view.js';

type Run = typeof pipelineRuns.$inferSelect;
type Rendition = typeof pipelineRenditions.$inferSelect;

const NOW = new Date('2026-12-17T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const HOUR = 3_600_000;

function run(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    userId: 'user-1',
    clipSlug: 'sintel-clip',
    status: 'processing',
    error: null,
    createdAt: ago(60_000),
    readyAt: null,
    finishedCount: 0,
    doneCount: 0,
    masterAssembledAt: null,
    ...overrides,
  };
}

function rendition(name: string, overrides: Partial<Rendition> = {}): Rendition {
  return {
    runId: 'run-1',
    name,
    status: 'queued',
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    outputBytes: null,
    segmentCount: null,
    error: null,
    attempts: 0,
    ...overrides,
  };
}

describe('toRunView', () => {
  it('ordena as qualidades da menor para a maior e calcula queuedMs', () => {
    const view = toRunView(
      run(),
      [
        rendition('1080p'),
        rendition('360p', {
          status: 'done',
          startedAt: ago(45_000),
          finishedAt: ago(30_000),
          durationMs: 12_000,
          outputBytes: 1234,
          segmentCount: 5,
        }),
        rendition('720p', { status: 'failed', error: 'tempo esgotado' }),
        rendition('480p', { status: 'processing', startedAt: ago(50_000) }),
      ],
      NOW,
    );
    expect(view.renditions.map((r) => r.name)).toEqual(['360p', '480p', '720p', '1080p']);
    expect(view.renditions[0]).toEqual({
      name: '360p',
      status: 'done',
      queuedMs: 15_000,
      startedAt: ago(45_000).toISOString(),
      finishedAt: ago(30_000).toISOString(),
      durationMs: 12_000,
      outputBytes: 1234,
      segmentCount: 5,
      error: null,
    });
    expect(view.renditions[1]).toMatchObject({
      queuedMs: 10_000,
      startedAt: ago(50_000).toISOString(),
      finishedAt: null,
    });
    expect(view.renditions[2]).toMatchObject({ queuedMs: null, error: 'tempo esgotado' });
    expect(view).toMatchObject({
      id: 'run-1',
      clipSlug: 'sintel-clip',
      status: 'processing',
      createdAt: ago(60_000).toISOString(),
      readyAt: null,
      masterUrlPath: null,
      expired: false,
      assembling: false,
    });
  });

  it('run ativo com o master reservado → montando', () => {
    const view = toRunView(run({ masterAssembledAt: ago(1_000) }), [], NOW);
    expect(view.assembling).toBe(true);
  });

  it('run final com o master montado → não está montando', () => {
    for (const status of ['ready', 'failed'] as const) {
      const view = toRunView(run({ status, masterAssembledAt: ago(1_000) }), [], NOW);
      expect(view.assembling).toBe(false);
    }
  });

  it('ready há menos de 23 h → masterUrlPath', () => {
    const view = toRunView(run({ status: 'ready', readyAt: ago(22 * HOUR) }), [], NOW);
    expect(view).toMatchObject({
      readyAt: ago(22 * HOUR).toISOString(),
      masterUrlPath: 'm/demo-run-1/master.m3u8',
      expired: false,
    });
  });

  it('ready há mais de 23 h → expirado antes de o ciclo de vida do R2 (1 dia) apagar os segmentos', () => {
    const view = toRunView(run({ status: 'ready', readyAt: ago(23 * HOUR + 60_000) }), [], NOW);
    expect(view).toMatchObject({ masterUrlPath: null, expired: true });
  });

  it('failed → sem masterUrlPath e com o motivo', () => {
    const view = toRunView(run({ status: 'failed', error: 'x' }), [], NOW);
    expect(view).toMatchObject({ error: 'x', masterUrlPath: null, expired: false });
  });
});
