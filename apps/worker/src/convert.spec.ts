import { failActiveRuns, schema, type Database } from '@zerocast/db';
import { and, eq } from 'drizzle-orm';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import {
  clock,
  FakeEncoder,
  fakeProbe,
  FakeStorage,
  flakyDatabase,
  NAMES,
  NOW,
  newRun,
  testDatabase,
} from '../test/fakes.js';
import { resetDb } from '../test/setup-db.js';
import { convertRendition, type ConvertDeps } from './convert.js';

const { pipelineRuns, pipelineRenditions } = schema;
/** init (4) + 2 segmentos (10 cada) + playlist (8), escritos pelo FakeEncoder. */
const FAKE_OUTPUT_BYTES = 32;

describe('convertRendition', () => {
  let db: Database;
  let pool: pg.Pool;
  let tmpDir: string;
  let storage: FakeStorage;
  let encoder: FakeEncoder;
  let deps: ConvertDeps;

  beforeAll(() => ({ db, pool } = testDatabase()));
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetDb(db);
    tmpDir = await mkdtemp(join(tmpdir(), 'zerocast-worker-test-'));
    storage = new FakeStorage();
    encoder = new FakeEncoder();
    deps = { db, storage, encoder, probe: fakeProbe, now: clock(), tmpDir };
  });
  afterEach(() => rm(tmpDir, { recursive: true, force: true }));

  const getRun = async (id: string) =>
    (await db.select().from(pipelineRuns).where(eq(pipelineRuns.id, id)))[0]!;
  const getRendition = async (runId: string, name: string) =>
    (
      await db
        .select()
        .from(pipelineRenditions)
        .where(and(eq(pipelineRenditions.runId, runId), eq(pipelineRenditions.name, name)))
    )[0]!;

  it('sucesso: baixa a fonte, converte, envia em demo/runs e grava as métricas', async () => {
    const runId = await newRun(db);
    await convertRendition(deps, runId, '720p');

    const rendition = await getRendition(runId, '720p');
    expect(rendition).toMatchObject({
      status: 'done',
      outputBytes: FAKE_OUTPUT_BYTES,
      segmentCount: 2,
      error: null,
      attempts: 1,
    });
    expect(rendition.durationMs).toBeGreaterThan(0);
    expect(storage.ops).toEqual([
      { op: 'download', key: 'demo/sources/spring-clip.mp4' },
      {
        op: 'uploadDir',
        prefix: `demo/runs/${runId}/720p`,
        files: ['index.m3u8', 'init.mp4', 'seg_00001.m4s', 'seg_00002.m4s'],
      },
    ]);
    expect(encoder.calls).toEqual([{ name: '720p', fps: 24 }]);
    expect(await getRun(runId)).toMatchObject({ status: 'processing', finishedCount: 1 });
    expect(await readdir(tmpDir)).toEqual([]);
  });

  it('falha do encoder → failed com o motivo, nada enviado e tmp limpo', async () => {
    const runId = await newRun(db);
    encoder.failFor.set('480p', new Error('FFmpeg saiu com código 1: Invalid data'));
    await expect(convertRendition(deps, runId, '480p')).resolves.toBeUndefined();

    expect(await getRendition(runId, '480p')).toMatchObject({
      status: 'failed',
      error: 'Falha na conversão: FFmpeg saiu com código 1: Invalid data',
      outputBytes: null,
    });
    expect(storage.count('uploadDir')).toBe(0);
    expect(await readdir(tmpDir)).toEqual([]);
  });

  it('falha no download → failed com o motivo', async () => {
    const runId = await newRun(db);
    storage.fail.download = new Error('NoSuchKey');
    await convertRendition(deps, runId, '360p');
    expect(await getRendition(runId, '360p')).toMatchObject({
      status: 'failed',
      error: 'Falha ao baixar a fonte: NoSuchKey',
    });
    expect(encoder.calls).toEqual([]);
    expect(await readdir(tmpDir)).toEqual([]);
  });

  it('falha no envio → failed com o motivo', async () => {
    const runId = await newRun(db);
    storage.fail.uploadDir = new Error('rede indisponível');
    await convertRendition(deps, runId, '360p');
    expect(await getRendition(runId, '360p')).toMatchObject({
      status: 'failed',
      error: 'Falha no envio da qualidade: rede indisponível',
    });
    expect(await readdir(tmpDir)).toEqual([]);
  });

  it('clipe aposentado: um run aceito antes da troca dos clipes continua convertendo', async () => {
    const runId = await newRun(db, 'sintel-clip');
    await convertRendition(deps, runId, '360p');
    expect(await getRendition(runId, '360p')).toMatchObject({ status: 'done', error: null });
    expect(storage.ops[0]).toEqual({ op: 'download', key: 'demo/sources/sintel-clip.mp4' });
  });

  it('clipe fora do catálogo → failed sem baixar nada', async () => {
    const runId = await newRun(db, 'nao-existe');
    await convertRendition(deps, runId, '360p');
    expect(await getRendition(runId, '360p')).toMatchObject({
      status: 'failed',
      error: 'Clipe de demonstração desconhecido: nao-existe',
    });
    expect(storage.ops).toEqual([]);
  });

  it('run inexistente → termina sem lançar e sem tocar no R2', async () => {
    await expect(convertRendition(deps, crypto.randomUUID(), '720p')).resolves.toBeUndefined();
    expect(storage.ops).toEqual([]);
    expect(encoder.calls).toEqual([]);
  });

  it('rendition já final → não refaz nada', async () => {
    const runId = await newRun(db);
    await convertRendition(deps, runId, '720p');
    await convertRendition(deps, runId, '720p');
    expect(storage.count('download')).toBe(1);
    expect((await getRendition(runId, '720p')).attempts).toBe(1);
    expect((await getRun(runId)).finishedCount).toBe(1);
  });

  it('a 4ª conclusão monta o master só com as done e o envia por último', async () => {
    const runId = await newRun(db);
    encoder.failFor.set('1080p', new Error('FFmpeg saiu com código 1'));
    for (const name of NAMES) await convertRendition(deps, runId, name);

    const last = storage.ops.at(-1);
    expect(last).toMatchObject({ op: 'put', key: `m/demo-${runId}/master.m3u8` });
    const master = last?.op === 'put' ? last.body : '';
    for (const name of ['720p', '480p', '360p']) {
      expect(master).toContain(`../../demo/runs/${runId}/${name}/index.m3u8`);
    }
    expect(master).not.toContain('1080p');
    expect(master).toContain('RESOLUTION=1280x546');
    expect(storage.count('put')).toBe(1);
    // A montagem usa os metadados já lidos: nada de baixar a fonte de novo.
    expect(storage.count('download')).toBe(4);
    expect(await getRun(runId)).toMatchObject({ status: 'ready', doneCount: 3, error: null });
  });

  it('as 4 em paralelo montam o master uma vez só', async () => {
    const runId = await newRun(db);
    await Promise.all(NAMES.map((name) => convertRendition(deps, runId, name)));
    expect(storage.count('put')).toBe(1);
    expect(storage.ops.at(-1)).toMatchObject({ op: 'put' });
    expect((await getRun(runId)).status).toBe('ready');
  });

  it('queda do banco antes da montagem: a nova tentativa da Lambda monta o master', async () => {
    const runId = await newRun(db);
    for (const name of ['1080p', '720p', '480p'] as const) {
      await convertRendition(deps, runId, name);
    }
    // Na 4ª: depois de converter, o finishRendition passa e o claimAssembly cai.
    const flaky = flakyDatabase(db, 'execute', 2);
    encoder.during = async () => {
      flaky.arm();
    };
    const flakyDeps = { ...deps, db: flaky.db };
    await expect(convertRendition(flakyDeps, runId, '360p')).rejects.toThrow(
      'conexão com o banco perdida',
    );
    expect(await getRendition(runId, '360p')).toMatchObject({ status: 'done' });
    expect(storage.count('put')).toBe(0);

    encoder.during = undefined;
    await convertRendition(deps, runId, '360p');
    expect(storage.ops.at(-1)).toMatchObject({ op: 'put', key: `m/demo-${runId}/master.m3u8` });
    expect(storage.count('put')).toBe(1);
    expect(encoder.calls.filter((c) => c.name === '360p')).toHaveLength(1);
    expect(await getRun(runId)).toMatchObject({ status: 'ready', doneCount: 4 });
  });

  it('run falhado pela trava no meio da conversão → nada é montado', async () => {
    const runId = await newRun(db);
    for (const name of ['1080p', '720p', '480p'] as const) {
      await convertRendition(deps, runId, name);
    }
    encoder.during = async () => {
      await failActiveRuns(db, 'pausada pela trava de custo', NOW);
    };
    await convertRendition(deps, runId, '360p');

    expect(storage.count('put')).toBe(0);
    expect(await getRun(runId)).toMatchObject({
      status: 'failed',
      error: 'pausada pela trava de custo',
      masterAssembledAt: null,
    });
    expect(await readdir(tmpDir)).toEqual([]);
  });
});
