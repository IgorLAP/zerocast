import {
  failActiveRuns,
  finishRendition,
  schema,
  startRendition,
  type Database,
  type RenditionResult,
} from '@zerocast/db';
import type { RenditionName } from '@zerocast/hls';
import { eq } from 'drizzle-orm';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import {
  clock,
  fakeProbe,
  FakeStorage,
  flakyDatabase,
  NAMES,
  NOW,
  newRun,
  testDatabase,
} from '../test/fakes.js';
import { resetDb } from '../test/setup-db.js';
import { assembleRun, type AssembleDeps } from './assemble.js';

const DONE: RenditionResult = {
  status: 'done',
  durationMs: 1000,
  outputBytes: 10,
  segmentCount: 5,
};
const FAILED: RenditionResult = { status: 'failed', error: 'FFmpeg saiu com código 1' };

describe('assembleRun', () => {
  let db: Database;
  let pool: pg.Pool;
  let tmpDir: string;
  let storage: FakeStorage;
  let deps: AssembleDeps;

  beforeAll(() => ({ db, pool } = testDatabase()));
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetDb(db);
    tmpDir = await mkdtemp(join(tmpdir(), 'zerocast-worker-test-'));
    storage = new FakeStorage();
    deps = { db, storage, probe: fakeProbe, now: clock(), tmpDir };
  });
  afterEach(() => rm(tmpDir, { recursive: true, force: true }));

  const getRun = async (id: string) =>
    (await db.select().from(schema.pipelineRuns).where(eq(schema.pipelineRuns.id, id)))[0]!;

  /** Run com as 4 renditions finalizadas; `failed` lista as que falharam. */
  async function finishedRun(failed: RenditionName[] = []): Promise<string> {
    const runId = await newRun(db);
    for (const name of NAMES) {
      await startRendition(db, runId, name, NOW);
      await finishRendition(db, runId, name, failed.includes(name) ? FAILED : DONE, NOW);
    }
    return runId;
  }

  it('sem os metadados em mãos, baixa a fonte e os lê; o master vai para m/demo-{runId}', async () => {
    const runId = await finishedRun(['360p']);
    await assembleRun(deps, runId);

    expect(storage.ops.map((o) => o.op)).toEqual(['download', 'put']);
    expect(storage.ops[0]).toEqual({ op: 'download', key: 'demo/sources/sintel-clip.mp4' });
    const put = storage.ops[1];
    expect(put).toMatchObject({ op: 'put', key: `m/demo-${runId}/master.m3u8` });
    const master = put?.op === 'put' ? put.body : '';
    expect(master.match(/#EXT-X-STREAM-INF/g)).toHaveLength(3);
    expect(master).toContain('RESOLUTION=1920x818');
    expect(master).toContain(`../../demo/runs/${runId}/1080p/index.m3u8`);
    expect(master).not.toContain('360p');
    expect(await getRun(runId)).toMatchObject({ status: 'ready', error: null });
    expect(await readdir(tmpDir)).toEqual([]);
  });

  it('com os metadados em mãos, não baixa a fonte', async () => {
    const runId = await finishedRun();
    await assembleRun(deps, runId, { width: 1920, height: 1080 });
    expect(storage.ops.map((o) => o.op)).toEqual(['put']);
    expect(storage.ops[0]).toMatchObject({ body: expect.stringContaining('RESOLUTION=1280x720') });
  });

  it('assemble repetido → um envio só', async () => {
    const runId = await finishedRun();
    await assembleRun(deps, runId);
    await assembleRun(deps, runId);
    expect(storage.count('put')).toBe(1);
  });

  it('0 done → run failed, sem master', async () => {
    const runId = await finishedRun([...NAMES]);
    await assembleRun(deps, runId);
    expect(storage.ops).toEqual([]);
    expect(await getRun(runId)).toMatchObject({
      status: 'failed',
      error: 'nenhuma qualidade foi convertida',
    });
  });

  it('0 done e queda do banco ao fechar o run → run failed com o motivo, sem ficar preso', async () => {
    const runId = await finishedRun([...NAMES]);
    const flaky = flakyDatabase(db, 'update');
    flaky.arm();
    await expect(assembleRun({ ...deps, db: flaky.db }, runId)).resolves.toBeUndefined();
    expect(await getRun(runId)).toMatchObject({
      status: 'failed',
      error: 'conexão com o banco perdida',
    });
  });

  it('run falhado pela trava → nada é montado', async () => {
    const runId = await finishedRun();
    await failActiveRuns(db, 'pausada pela trava de custo', NOW);
    await assembleRun(deps, runId);
    expect(storage.ops).toEqual([]);
    expect((await getRun(runId)).error).toBe('pausada pela trava de custo');
  });

  it('junção ainda aberta → nada é montado', async () => {
    const runId = await newRun(db);
    await assembleRun(deps, runId);
    expect(storage.ops).toEqual([]);
    expect((await getRun(runId)).status).toBe('queued');
  });

  it('falha no envio do master → run failed com o motivo, sem ficar preso', async () => {
    const runId = await finishedRun();
    storage.fail.put = new Error('rede indisponível');
    await expect(assembleRun(deps, runId)).resolves.toBeUndefined();
    expect(await getRun(runId)).toMatchObject({
      status: 'failed',
      error: 'Falha no envio do master: rede indisponível',
    });
    expect(await readdir(tmpDir)).toEqual([]);
  });

  it('falha ao baixar a fonte → run failed com o motivo', async () => {
    const runId = await finishedRun();
    storage.fail.download = new Error('NoSuchKey');
    await assembleRun(deps, runId);
    expect(await getRun(runId)).toMatchObject({
      status: 'failed',
      error: 'Falha ao baixar a fonte: NoSuchKey',
    });
    expect(storage.count('put')).toBe(0);
  });
});
