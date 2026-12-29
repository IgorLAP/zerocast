import {
  claimAssembly,
  finishRendition,
  schema,
  startRendition,
  type Database,
} from '@zerocast/db';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { flakyDatabase, NAMES, newRun, testDatabase } from '../../test/fakes.js';
import { resetDb, TEST_DATABASE_URL } from '../../test/setup-db.js';
import { FakeWorkerControl } from '../../test/guard-fakes.js';
import { applyDecision, type ApplyDeps } from './apply.js';
import type { Decision } from './decide.js';
import type { MeasureOutcome } from './usage.js';

const NOW = new Date('2026-12-19T12:00:00Z');
const WORKER_TIMEOUT_S = 300;
const DONE = { status: 'done', durationMs: 1000, outputBytes: 10, segmentCount: 2 } as const;
const LOCK_REASON = 'r2ClassA em 85% da cota';

const ok: MeasureOutcome = {
  ok: true,
  usage: [
    { metric: 'lambdaRequests', value: 10, limit: 1_000_000 },
    { metric: 'r2ClassA', value: 850_000, limit: 1_000_000 },
  ],
};
const failed: MeasureOutcome = { ok: false, error: 'timeout' };
const keep: Decision = { lock: false, reason: null, consecutiveFailures: 0 };
const lock: Decision = { lock: true, reason: LOCK_REASON, consecutiveFailures: 0 };

describe('applyDecision', () => {
  let db: Database;
  let pool: pg.Pool;
  let worker: FakeWorkerControl;
  let deps: ApplyDeps;

  beforeAll(() => ({ db, pool } = testDatabase()));
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetDb(db);
    worker = new FakeWorkerControl();
    deps = { db, worker, workerTimeoutS: WORKER_TIMEOUT_S, now: () => NOW };
  });

  const getLock = async () => (await db.select().from(schema.costLock))[0]!;
  const getRun = async (id: string) =>
    (await db.select().from(schema.pipelineRuns).where(eq(schema.pipelineRuns.id, id)))[0]!;
  const getRendition = async (runId: string, name: string) =>
    (
      await db
        .select()
        .from(schema.pipelineRenditions)
        .where(eq(schema.pipelineRenditions.runId, runId))
    ).find((r) => r.name === name)!;

  describe('snapshots e contador', () => {
    it('medição ok grava um snapshot por métrica, com a origem', async () => {
      await applyDecision(deps, ok, keep);
      const rows = await db.select().from(schema.usageSnapshots);
      expect(rows).toEqual([
        expect.objectContaining({
          takenAt: NOW,
          metric: 'lambdaRequests',
          value: 10,
          limit: 1_000_000,
          source: 'aws',
        }),
        expect.objectContaining({
          takenAt: NOW,
          metric: 'r2ClassA',
          value: 850_000,
          limit: 1_000_000,
          source: 'cloudflare',
        }),
      ]);
    });

    it('medição com erro não grava snapshot e guarda o contador de falhas', async () => {
      await applyDecision(deps, failed, { lock: false, reason: null, consecutiveFailures: 2 });
      expect(await db.select().from(schema.usageSnapshots)).toEqual([]);
      expect(await getLock()).toMatchObject({ locked: false, consecutiveFailures: 2 });
      expect(worker.blocked).toBe(0);
    });
  });

  describe('trava', () => {
    it('trava: grava a trava, falha os runs ativos e zera a concorrência do worker', async () => {
      const active = await newRun(db);
      await startRendition(db, active, '1080p', NOW);
      const result = await applyDecision(deps, ok, lock);

      expect(result).toMatchObject({ locked: true, newlyLocked: true, failedRuns: 1 });
      expect(await getLock()).toMatchObject({ locked: true, reason: LOCK_REASON, lockedAt: NOW });
      expect(await getRun(active)).toMatchObject({
        status: 'failed',
        error: 'pausada pela trava de custo',
      });
      expect(worker.blocked).toBe(1);
    });

    it('qualidade que conclui depois da trava não monta master', async () => {
      const runId = await newRun(db);
      for (const name of NAMES) await startRendition(db, runId, name, NOW);
      for (const name of NAMES.slice(0, 3)) await finishRendition(db, runId, name, DONE, NOW);
      await applyDecision(deps, ok, lock);

      await expect(finishRendition(db, runId, '360p', DONE, NOW)).resolves.toEqual({
        shouldAssemble: false,
      });
      await expect(claimAssembly(db, runId, NOW)).resolves.toBeNull();
      expect(await getRun(runId)).toMatchObject({ status: 'failed', masterAssembledAt: null });
    });

    it('já travado: falha de novo os runs ativos, mantém o motivo e reafirma a concorrência 0', async () => {
      await applyDecision(deps, ok, lock);
      // Run que a API criou depois de ler a trava destravada, com a junção já fechada e sem master.
      const later = await newRun(db);
      for (const name of NAMES) await startRendition(db, later, name, NOW);
      for (const name of NAMES) await finishRendition(db, later, name, DONE, NOW);
      const result = await applyDecision(deps, ok, { ...lock, reason: 'outra cota' });

      expect(result).toMatchObject({ locked: true, newlyLocked: false, failedRuns: 1 });
      expect(await getRun(later)).toMatchObject({
        status: 'failed',
        error: 'pausada pela trava de custo',
        masterAssembledAt: null,
      });
      expect(worker.assembled).toEqual([]);
      await expect(claimAssembly(db, later, NOW)).resolves.toBeNull();
      expect(await getLock()).toMatchObject({ locked: true, reason: LOCK_REASON });
      expect(worker.blocked).toBe(2);
    });

    it('trava gravada mas failActiveRuns caiu: a execução seguinte falha o run ativo', async () => {
      const active = await newRun(db);
      // 1º execute: gravação da trava; 2º: failActiveRuns (a releitura da trava roda no tx).
      const flaky = flakyDatabase(db, 'execute', 2);
      flaky.arm();
      await expect(applyDecision({ ...deps, db: flaky.db }, ok, lock)).rejects.toThrow(
        'conexão com o banco perdida',
      );
      expect((await getLock()).locked).toBe(true);
      expect((await getRun(active)).status).toBe('queued');

      await applyDecision(deps, ok, { ...lock, reason: null });
      expect(await getRun(active)).toMatchObject({
        status: 'failed',
        error: 'pausada pela trava de custo',
      });
    });

    it('falha ao zerar a concorrência: a trava fica, a varredura roda e o erro sobe', async () => {
      const active = await newRun(db);
      const stuck = await newRun(db);
      await db
        .update(schema.pipelineRuns)
        .set({ status: 'processing', masterAssembledAt: new Date(NOW.getTime() - 16 * 60_000) })
        .where(eq(schema.pipelineRuns.id, stuck));
      worker.failBlock = new Error('AccessDenied');

      await expect(applyDecision(deps, ok, lock)).rejects.toThrow('AccessDenied');
      expect(await getLock()).toMatchObject({ locked: true, reason: LOCK_REASON });
      expect((await getRun(active)).error).toBe('pausada pela trava de custo');

      // Próxima hora: ainda travado, a guard tenta zerar de novo.
      worker.failBlock = undefined;
      await expect(applyDecision(deps, ok, { ...lock, reason: null })).resolves.toMatchObject({
        locked: true,
      });
      expect(worker.blocked).toBe(1);
    });

    it('zera a concorrência com a linha da trava presa: a liberação do admin espera', async () => {
      const probe = new pg.Client({ connectionString: TEST_DATABASE_URL });
      await probe.connect();
      try {
        worker.onBlock = async () => {
          await expect(
            probe.query('SELECT 1 FROM cost_lock WHERE id = 1 FOR UPDATE NOWAIT'),
          ).rejects.toMatchObject({ code: '55P03' });
        };
        await applyDecision(deps, ok, lock);
        expect(worker.blocked).toBe(1);
        // Depois da execução, a linha fica livre.
        await expect(
          probe.query('SELECT 1 FROM cost_lock WHERE id = 1 FOR UPDATE NOWAIT'),
        ).resolves.toBeDefined();
      } finally {
        await probe.end();
      }
    });

    it('liberado pelo admin entre gravar a trava e zerar o worker: não zera', async () => {
      const releasedMidway = new Proxy(db, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (prop !== 'transaction') return value;
          return async (...args: unknown[]) => {
            await target.update(schema.costLock).set({ locked: false });
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      const result = await applyDecision({ ...deps, db: releasedMidway }, ok, lock);
      expect(result).toMatchObject({ newlyLocked: true });
      expect(worker.blocked).toBe(0);
      expect((await getLock()).locked).toBe(false);
    });

    it('destravado pelo admin entre a leitura e a escrita: não trava de novo sem motivo novo', async () => {
      const result = await applyDecision(deps, ok, {
        lock: true,
        reason: null,
        consecutiveFailures: 0,
      });
      expect(result).toMatchObject({ locked: false, newlyLocked: false });
      expect((await getLock()).locked).toBe(false);
      expect(worker.blocked).toBe(0);
    });
  });

  describe('varredura', () => {
    it('qualidade que morreu calada vira "tempo esgotado" e a guard dispara a montagem', async () => {
      const runId = await newRun(db);
      const stale = new Date(NOW.getTime() - (WORKER_TIMEOUT_S + 61) * 1000);
      for (const name of NAMES) await startRendition(db, runId, name, stale);
      for (const name of NAMES.slice(0, 3)) await finishRendition(db, runId, name, DONE, stale);

      const result = await applyDecision(deps, ok, keep);

      expect(result.assembled).toEqual([runId]);
      expect(worker.assembled).toEqual([runId]);
      expect(await getRendition(runId, '360p')).toMatchObject({
        status: 'failed',
        error: 'tempo esgotado',
      });
    });

    it('master reservado e nunca fechado há mais de 15 min → run failed', async () => {
      const runId = await newRun(db);
      await db
        .update(schema.pipelineRuns)
        .set({ status: 'processing', masterAssembledAt: new Date(NOW.getTime() - 16 * 60_000) })
        .where(eq(schema.pipelineRuns.id, runId));

      await expect(applyDecision(deps, ok, keep)).resolves.toMatchObject({ stuckAssemblies: 1 });
      expect(await getRun(runId)).toMatchObject({ status: 'failed', error: 'tempo esgotado' });
    });

    it('uma montagem que não sai não impede as outras; o erro sobe no fim', async () => {
      const stale = new Date(NOW.getTime() - (WORKER_TIMEOUT_S + 61) * 1000);
      const runs = [await newRun(db), await newRun(db)];
      for (const runId of runs) {
        for (const name of NAMES) await startRendition(db, runId, name, stale);
      }
      worker.failAssemble = new Error('TooManyRequests');

      await expect(applyDecision(deps, ok, keep)).rejects.toThrow('TooManyRequests');
      expect(worker.assembleAttempts).toBe(2);
    });

    it('montagem que falhou numa execução é disparada de novo na seguinte', async () => {
      const stale = new Date(NOW.getTime() - (WORKER_TIMEOUT_S + 61) * 1000);
      const runId = await newRun(db);
      for (const name of NAMES) await startRendition(db, runId, name, stale);
      worker.failAssemble = new Error('TooManyRequests');
      await expect(applyDecision(deps, ok, keep)).rejects.toThrow('TooManyRequests');
      expect(worker.assembled).toEqual([]);

      worker.failAssemble = undefined;
      await expect(applyDecision(deps, ok, keep)).resolves.toMatchObject({ assembled: [runId] });
      expect(worker.assembled).toEqual([runId]);
    });
  });
});
