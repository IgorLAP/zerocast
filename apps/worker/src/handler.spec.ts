import { schema, type Database } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import {
  clock,
  FakeEncoder,
  fakeProbe,
  FakeStorage,
  NAMES,
  newRun,
  testDatabase,
} from '../test/fakes.js';
import { resetDb, TEST_DATABASE_URL } from '../test/setup-db.js';
import type { ConvertDeps } from './convert.js';
import { createHandler, type WorkerEvent } from './handler.js';

describe('handler', () => {
  let db: Database;
  let pool: pg.Pool;
  let tmpDir: string;
  let storage: FakeStorage;
  let deps: ConvertDeps;

  beforeAll(() => ({ db, pool } = testDatabase()));
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetDb(db);
    tmpDir = await mkdtemp(join(tmpdir(), 'zerocast-worker-test-'));
    storage = new FakeStorage();
    deps = {
      db,
      storage,
      encoder: new FakeEncoder(),
      probe: fakeProbe,
      now: clock(),
      tmpDir,
    };
  });
  afterEach(() => rm(tmpDir, { recursive: true, force: true }));

  const getRun = async (id: string) =>
    (await db.select().from(schema.pipelineRuns).where(eq(schema.pipelineRuns.id, id)))[0]!;

  describe('createHandler', () => {
    it('evento de qualidade converte; a 4ª monta o master', async () => {
      const handle = createHandler(async () => deps);
      const runId = await newRun(db);
      for (const rendition of NAMES) await handle({ runId, rendition });
      expect(storage.count('uploadDir')).toBe(4);
      expect(storage.ops.at(-1)).toMatchObject({ key: `m/demo-${runId}/master.m3u8` });
      expect((await getRun(runId)).status).toBe('ready');
    });

    it('evento de montagem só monta (idempotente)', async () => {
      const runId = await newRun(db);
      const handle = createHandler(async () => deps);
      await handle({ runId, action: 'assemble' });
      expect(storage.ops).toEqual([]);
    });

    it.each([
      [null],
      [{}],
      [{ runId: 'nao-e-uuid', rendition: '720p' }],
      [{ runId: crypto.randomUUID(), rendition: '4k' }],
      [{ runId: crypto.randomUUID(), action: 'apagar' }],
    ])('evento inválido %j → registra e termina sem lançar', async (event) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const getDeps = vi.fn(async () => deps);
      await expect(createHandler(getDeps)(event as WorkerEvent)).resolves.toBeUndefined();
      expect(getDeps).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(expect.stringContaining('Evento inválido'));
      error.mockRestore();
    });
  });

  describe('handler da Lambda', () => {
    const ENV = {
      DATABASE_URL: TEST_DATABASE_URL,
      R2_ACCOUNT_ID: 'conta',
      R2_ACCESS_KEY_ID: 'id',
      R2_SECRET_ACCESS_KEY: 'segredo',
      R2_BUCKET: 'bucket',
    };

    async function freshHandler() {
      vi.resetModules();
      return (await import('./handler.js')).handler;
    }

    afterEach(() => vi.unstubAllEnvs());

    it('run inexistente → termina sem lançar, nos dois tipos de evento', async () => {
      for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
      vi.stubEnv('SSM_PREFIX', '');
      const handler = await freshHandler();
      const runId = crypto.randomUUID();
      await expect(handler({ runId, rendition: '720p' })).resolves.toBeUndefined();
      await expect(handler({ runId, action: 'assemble' })).resolves.toBeUndefined();
    });

    it('falha na inicialização é tentada de novo na invocação seguinte', async () => {
      for (const name of Object.keys(ENV)) vi.stubEnv(name, '');
      vi.stubEnv('SSM_PREFIX', '');
      const handler = await freshHandler();
      const event = { runId: crypto.randomUUID(), rendition: '720p' } as const;
      await expect(handler(event)).rejects.toThrow('Variáveis de ambiente ausentes');
      for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
      await expect(handler(event)).resolves.toBeUndefined();
    });
  });
});
