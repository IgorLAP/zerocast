import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { resetDb, TEST_DATABASE_URL } from '../test/setup-db.js';
import {
  claimAssembly,
  completeRun,
  failActiveRuns,
  failRun,
  failStaleRendition,
  failStuckAssemblies,
  findRunsAwaitingAssembly,
  finishRendition,
  markStaleRenditions,
  startRendition,
} from './pipeline.js';
import * as schema from './schema.js';

const { users, pipelineRuns, pipelineRenditions } = schema;

const NAMES = ['1080p', '720p', '480p', '360p'] as const;
const NOW = new Date('2026-12-17T12:00:00Z');
const DONE = {
  status: 'done',
  durationMs: 1200,
  outputBytes: 5_000_000_000,
  segmentCount: 7,
} as const;
const FAILED = { status: 'failed', error: 'ffmpeg saiu com código 1' } as const;

describe('pipeline', () => {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 8 });
  const db = drizzle(pool, { schema });

  beforeEach(() => resetDb(db));
  afterAll(() => pool.end());

  async function newRun(createdAt = NOW): Promise<string> {
    const [user] = await db
      .insert(users)
      .values({ email: `${crypto.randomUUID()}@x.y`, passwordHash: 'h' })
      .returning();
    const [run] = await db
      .insert(pipelineRuns)
      .values({ userId: user!.id, clipSlug: 'sintel-trecho', createdAt })
      .returning();
    await db.insert(pipelineRenditions).values(NAMES.map((name) => ({ runId: run!.id, name })));
    return run!.id;
  }

  const getRun = async (id: string) =>
    (await db.select().from(pipelineRuns).where(eq(pipelineRuns.id, id)))[0]!;
  const getRendition = async (runId: string, name: string) =>
    (
      await db
        .select()
        .from(pipelineRenditions)
        .where(and(eq(pipelineRenditions.runId, runId), eq(pipelineRenditions.name, name)))
    )[0]!;

  async function startAll(runId: string): Promise<void> {
    for (const name of NAMES) await startRendition(db, runId, name, NOW);
  }

  describe('startRendition', () => {
    it('queued → processing com tentativa e início; o run também passa a processing', async () => {
      const runId = await newRun();
      await expect(startRendition(db, runId, '720p', NOW)).resolves.toBe('started');
      expect(await getRendition(runId, '720p')).toMatchObject({
        status: 'processing',
        attempts: 1,
        startedAt: NOW,
      });
      expect((await getRun(runId)).status).toBe('processing');
    });

    it('reinicia uma rendition em processing (nova tentativa da Lambda)', async () => {
      const runId = await newRun();
      await startRendition(db, runId, '720p', NOW);
      const later = new Date(NOW.getTime() + 60_000);
      await expect(startRendition(db, runId, '720p', later)).resolves.toBe('started');
      expect(await getRendition(runId, '720p')).toMatchObject({ attempts: 2, startedAt: later });
    });

    it('não reinicia uma rendition já final', async () => {
      const runId = await newRun();
      await startRendition(db, runId, '720p', NOW);
      await finishRendition(db, runId, '720p', FAILED, NOW);
      await expect(startRendition(db, runId, '720p', NOW)).resolves.toBe('already_final');
      expect(await getRendition(runId, '720p')).toMatchObject({ status: 'failed', attempts: 1 });
    });

    it('run failed → run_not_active, sem tocar na rendition', async () => {
      const runId = await newRun();
      await failActiveRuns(db, 'pausada pela trava de custo', NOW);
      await expect(startRendition(db, runId, '720p', NOW)).resolves.toBe('run_not_active');
      expect((await getRendition(runId, '720p')).attempts).toBe(0);
    });

    it('run inexistente (conta excluída) → run_not_active; finishRendition resolve sem lançar', async () => {
      const runId = await newRun();
      await startRendition(db, runId, '720p', NOW);
      const { userId } = await getRun(runId);
      await db.delete(users).where(eq(users.id, userId));
      await expect(startRendition(db, runId, '480p', NOW)).resolves.toBe('run_not_active');
      await expect(finishRendition(db, runId, '720p', DONE, NOW)).resolves.toEqual({
        shouldAssemble: false,
      });
    });
  });

  describe('finishRendition', () => {
    it('4 finais concorrentes → exatamente um shouldAssemble', async () => {
      const runId = await newRun();
      await startAll(runId);
      const results = await Promise.all(
        NAMES.map((name) => finishRendition(db, runId, name, DONE, NOW)),
      );
      expect(results.filter((r) => r.shouldAssemble)).toHaveLength(1);
      expect(await getRun(runId)).toMatchObject({ finishedCount: 4, doneCount: 4 });
      expect(await getRendition(runId, '1080p')).toMatchObject({
        status: 'done',
        finishedAt: NOW,
        durationMs: 1200,
        outputBytes: 5_000_000_000,
        segmentCount: 7,
      });
    });

    it('repetir o final da mesma rendition não incrementa a junção', async () => {
      const runId = await newRun();
      await startAll(runId);
      await finishRendition(db, runId, '720p', DONE, NOW);
      await finishRendition(db, runId, '720p', FAILED, NOW);
      await Promise.all([1, 2, 3].map(() => finishRendition(db, runId, '480p', DONE, NOW)));
      expect(await getRun(runId)).toMatchObject({ finishedCount: 2, doneCount: 2 });
      expect((await getRendition(runId, '720p')).status).toBe('done');
    });

    it('registra o erro da rendition que falhou', async () => {
      const runId = await newRun();
      await startAll(runId);
      await finishRendition(db, runId, '720p', FAILED, NOW);
      expect(await getRendition(runId, '720p')).toMatchObject({
        status: 'failed',
        error: 'ffmpeg saiu com código 1',
        finishedAt: NOW,
      });
      expect(await getRun(runId)).toMatchObject({ finishedCount: 1, doneCount: 0 });
    });
  });

  describe('claimAssembly e completeRun', () => {
    it('claimAssembly concorrente → um só não nulo, com as 4 qualidades', async () => {
      const runId = await newRun();
      await startAll(runId);
      for (const name of NAMES) await finishRendition(db, runId, name, DONE, NOW);
      const claims = await Promise.all([1, 2, 3, 4].map(() => claimAssembly(db, runId, NOW)));
      const won = claims.filter((c) => c !== null);
      expect(won).toHaveLength(1);
      expect([...won[0]!.doneRenditions].sort()).toEqual([...NAMES].sort());
      expect((await getRun(runId)).masterAssembledAt).toEqual(NOW);
    });

    it('antes das 4 finais → null', async () => {
      const runId = await newRun();
      await startAll(runId);
      await finishRendition(db, runId, '720p', DONE, NOW);
      await expect(claimAssembly(db, runId, NOW)).resolves.toBeNull();
    });

    it('sucesso parcial: 2 done e 2 failed → master com 2 e run ready', async () => {
      const runId = await newRun();
      await startAll(runId);
      const results = await Promise.all([
        finishRendition(db, runId, '1080p', FAILED, NOW),
        finishRendition(db, runId, '720p', DONE, NOW),
        finishRendition(db, runId, '480p', DONE, NOW),
        finishRendition(db, runId, '360p', FAILED, NOW),
      ]);
      expect(results.filter((r) => r.shouldAssemble)).toHaveLength(1);
      const claim = await claimAssembly(db, runId, NOW);
      expect([...claim!.doneRenditions].sort()).toEqual(['480p', '720p']);
      await completeRun(db, runId, claim!.doneRenditions.length, NOW);
      expect(await getRun(runId)).toMatchObject({ status: 'ready', readyAt: NOW, error: null });
    });

    it('0 done → run failed com o motivo', async () => {
      const runId = await newRun();
      await startAll(runId);
      for (const name of NAMES) await finishRendition(db, runId, name, FAILED, NOW);
      const claim = await claimAssembly(db, runId, NOW);
      expect(claim).toEqual({ doneRenditions: [] });
      await completeRun(db, runId, 0, NOW);
      expect(await getRun(runId)).toMatchObject({
        status: 'failed',
        error: 'nenhuma qualidade foi convertida',
        readyAt: null,
      });
    });

    it('completeRun não reabre um run que a trava de custo já falhou', async () => {
      const runId = await newRun();
      await failActiveRuns(db, 'pausada pela trava de custo', NOW);
      await completeRun(db, runId, 2, NOW);
      expect(await getRun(runId)).toMatchObject({
        status: 'failed',
        error: 'pausada pela trava de custo',
      });
    });
  });

  describe('failRun', () => {
    it('falha um run ativo com o motivo', async () => {
      const runId = await newRun();
      await failRun(db, runId, 'Falha no envio do master: rede');
      expect(await getRun(runId)).toMatchObject({
        status: 'failed',
        error: 'Falha no envio do master: rede',
        readyAt: null,
      });
    });

    it('não mexe num run que já terminou', async () => {
      const runId = await newRun();
      await completeRun(db, runId, 4, NOW);
      await failRun(db, runId, 'tarde demais');
      expect(await getRun(runId)).toMatchObject({ status: 'ready', error: null });
    });
  });

  describe('markStaleRenditions', () => {
    const WORKER_TIMEOUT_S = 120;

    it('falha processing vencida e queued > 15 min e devolve o run para montar', async () => {
      const createdAt = new Date(NOW.getTime() - 16 * 60_000);
      const runId = await newRun(createdAt);
      const stale = new Date(NOW.getTime() - (WORKER_TIMEOUT_S + 61) * 1000);
      await startRendition(db, runId, '1080p', stale);
      await startRendition(db, runId, '720p', stale);
      await startRendition(db, runId, '480p', stale);
      await finishRendition(db, runId, '720p', DONE, stale);
      await finishRendition(db, runId, '480p', DONE, stale);
      // 1080p em processing vencida; 360p ainda queued desde a criação do run.

      await expect(markStaleRenditions(db, NOW, WORKER_TIMEOUT_S)).resolves.toEqual([runId]);
      for (const name of ['1080p', '360p']) {
        expect(await getRendition(runId, name)).toMatchObject({
          status: 'failed',
          error: 'tempo esgotado',
        });
      }
      expect(await getRun(runId)).toMatchObject({ finishedCount: 4, doneCount: 2 });
    });

    it('não toca em renditions dentro do prazo', async () => {
      const createdAt = new Date(NOW.getTime() - 14 * 60_000);
      const runId = await newRun(createdAt);
      const recent = new Date(NOW.getTime() - (WORKER_TIMEOUT_S + 59) * 1000);
      await startRendition(db, runId, '1080p', recent);

      await expect(markStaleRenditions(db, NOW, WORKER_TIMEOUT_S)).resolves.toEqual([]);
      expect((await getRendition(runId, '1080p')).status).toBe('processing');
      expect((await getRendition(runId, '360p')).status).toBe('queued');
      expect((await getRun(runId)).finishedCount).toBe(0);
    });

    it('só devolve o run quando a junção fecha', async () => {
      const runId = await newRun(new Date(NOW.getTime() - 16 * 60_000));
      await startRendition(db, runId, '1080p', NOW);
      await expect(markStaleRenditions(db, NOW, WORKER_TIMEOUT_S)).resolves.toEqual([]);
      expect(await getRun(runId)).toMatchObject({ finishedCount: 3, doneCount: 0 });
    });

    it('não derruba a rendition reiniciada entre a escolha dos candidatos e a escrita', async () => {
      const runId = await newRun(new Date(NOW.getTime() - 16 * 60_000));
      const stale = new Date(NOW.getTime() - (WORKER_TIMEOUT_S + 61) * 1000);
      await startRendition(db, runId, '1080p', stale);
      // A varredura escolheu a 1080p como vencida; antes da escrita, a nova tentativa da Lambda
      // a reinicia com startedAt novo.
      await startRendition(db, runId, '1080p', NOW);

      await expect(failStaleRendition(db, runId, '1080p', NOW, WORKER_TIMEOUT_S)).resolves.toEqual({
        shouldAssemble: false,
      });
      expect(await getRendition(runId, '1080p')).toMatchObject({
        status: 'processing',
        attempts: 2,
        error: null,
      });
      expect((await getRun(runId)).finishedCount).toBe(0);
    });

    it('não derruba a queued de um run recente', async () => {
      const runId = await newRun(new Date(NOW.getTime() - 14 * 60_000));
      await expect(failStaleRendition(db, runId, '360p', NOW, WORKER_TIMEOUT_S)).resolves.toEqual({
        shouldAssemble: false,
      });
      expect((await getRendition(runId, '360p')).status).toBe('queued');
    });
  });

  describe('findRunsAwaitingAssembly', () => {
    it('devolve só runs ativos com a junção fechada e sem master reservado', async () => {
      const awaiting = await newRun();
      await startAll(awaiting);
      for (const name of NAMES) await finishRendition(db, awaiting, name, DONE, NOW);

      const partial = await newRun();
      await startAll(partial);
      await finishRendition(db, partial, '720p', DONE, NOW);

      const claimed = await newRun();
      await startAll(claimed);
      for (const name of NAMES) await finishRendition(db, claimed, name, DONE, NOW);
      await claimAssembly(db, claimed, NOW);

      const locked = await newRun();
      await startAll(locked);
      for (const name of NAMES) await finishRendition(db, locked, name, DONE, NOW);
      await failRun(db, locked, 'pausada pela trava de custo');

      await expect(findRunsAwaitingAssembly(db)).resolves.toEqual([awaiting]);
    });
  });

  describe('failStuckAssemblies', () => {
    async function claimedAt(at: Date): Promise<string> {
      const runId = await newRun();
      await startAll(runId);
      for (const name of NAMES) await finishRendition(db, runId, name, DONE, at);
      await claimAssembly(db, runId, at);
      return runId;
    }

    it('falha o run com o master reservado há mais de 15 min e nunca fechado', async () => {
      const stuck = await claimedAt(new Date(NOW.getTime() - 16 * 60_000));
      const recent = await claimedAt(new Date(NOW.getTime() - 14 * 60_000));
      const closed = await claimedAt(new Date(NOW.getTime() - 60 * 60_000));
      await completeRun(db, closed, 4, NOW);

      await expect(failStuckAssemblies(db, NOW)).resolves.toBe(1);

      expect(await getRun(stuck)).toMatchObject({ status: 'failed', error: 'tempo esgotado' });
      expect((await getRun(recent)).status).toBe('processing');
      expect((await getRun(closed)).status).toBe('ready');
      await expect(failStuckAssemblies(db, NOW)).resolves.toBe(0);
    });

    it('falha também as renditions não finais do run preso', async () => {
      const at = new Date(NOW.getTime() - 16 * 60_000);
      const runId = await newRun();
      await db
        .update(pipelineRuns)
        .set({ status: 'processing', masterAssembledAt: at })
        .where(eq(pipelineRuns.id, runId));

      await expect(failStuckAssemblies(db, NOW)).resolves.toBe(1);

      expect(await getRendition(runId, '720p')).toMatchObject({
        status: 'failed',
        error: 'tempo esgotado',
        finishedAt: NOW,
      });
    });

    it('não toca em run sem master reservado', async () => {
      const runId = await newRun(new Date(NOW.getTime() - 60 * 60_000));
      await expect(failStuckAssemblies(db, NOW)).resolves.toBe(0);
      expect((await getRun(runId)).status).toBe('queued');
    });
  });

  describe('failActiveRuns', () => {
    it('falha os runs em andamento e as renditions não finais; finais tardios não montam', async () => {
      const runId = await newRun();
      const queuedRunId = await newRun();
      const readyRunId = await newRun();
      await startAll(runId);
      await finishRendition(db, runId, '1080p', DONE, NOW);
      await startAll(readyRunId);
      for (const name of NAMES) await finishRendition(db, readyRunId, name, DONE, NOW);
      await completeRun(db, readyRunId, 4, NOW);

      await expect(failActiveRuns(db, 'pausada pela trava de custo', NOW)).resolves.toBe(2);

      for (const id of [runId, queuedRunId]) {
        expect(await getRun(id)).toMatchObject({
          status: 'failed',
          error: 'pausada pela trava de custo',
        });
      }
      expect((await getRun(readyRunId)).status).toBe('ready');
      expect((await getRendition(runId, '1080p')).status).toBe('done');
      expect(await getRendition(runId, '720p')).toMatchObject({
        status: 'failed',
        error: 'pausada pela trava de custo',
        finishedAt: NOW,
      });

      const late = await Promise.all(
        NAMES.slice(1).map((name) => finishRendition(db, runId, name, DONE, NOW)),
      );
      expect(late.every((r) => !r.shouldAssemble)).toBe(true);
      await expect(claimAssembly(db, runId, NOW)).resolves.toBeNull();
    });

    it('run que fecha a junção depois da trava não monta', async () => {
      const runId = await newRun();
      await startAll(runId);
      for (const name of NAMES.slice(0, 3)) await finishRendition(db, runId, name, DONE, NOW);
      await db
        .update(pipelineRuns)
        .set({ status: 'failed', error: 'pausada pela trava de custo' })
        .where(eq(pipelineRuns.id, runId));

      await expect(finishRendition(db, runId, '360p', DONE, NOW)).resolves.toEqual({
        shouldAssemble: false,
      });
      expect((await getRun(runId)).finishedCount).toBe(4);
      await expect(claimAssembly(db, runId, NOW)).resolves.toBeNull();
    });
  });
});
