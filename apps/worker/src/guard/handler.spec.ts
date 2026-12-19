import { schema, type Database } from '@zerocast/db';
import type pg from 'pg';
import { newRun, testDatabase } from '../../test/fakes.js';
import { FakeWorkerControl } from '../../test/guard-fakes.js';
import { resetDb } from '../../test/setup-db.js';
import { createGuardHandler, type GuardDeps } from './handler.js';
import type { UsageInput } from './usage.js';

const NOW = new Date('2026-12-19T12:00:00Z');

/** Medição com as classes A do R2 na fração indicada da cota. */
const measured = (classAFraction: number): UsageInput => ({
  functions: [{ memoryMb: 1024, invocations: 100, durationMsSum: 50_000 }],
  sqsRequests: 500,
  r2: { storageBytes: 2 ** 30, classA: classAFraction * 1_000_000, classB: 0 },
});

describe('guard handler', () => {
  let db: Database;
  let pool: pg.Pool;
  let worker: FakeWorkerControl;
  let measure: () => Promise<UsageInput>;
  let deps: GuardDeps;

  beforeAll(() => ({ db, pool } = testDatabase()));
  afterAll(() => pool.end());

  beforeEach(async () => {
    await resetDb(db);
    worker = new FakeWorkerControl();
    measure = async () => measured(0.1);
    deps = {
      db,
      worker,
      workerTimeoutS: 300,
      now: () => NOW,
      measure: () => measure(),
    };
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const getLock = async () => (await db.select().from(schema.costLock))[0]!;
  const handle = () => createGuardHandler(async () => deps)();

  it('abaixo de 80%: grava os snapshots e não trava', async () => {
    await handle();
    expect(await db.select().from(schema.usageSnapshots)).toHaveLength(6);
    expect(await getLock()).toMatchObject({ locked: false, consecutiveFailures: 0 });
    expect(worker.blocked).toBe(0);
  });

  it('80% de uma cota: trava, falha os runs ativos e bloqueia o worker', async () => {
    const runId = await newRun(db);
    measure = async () => measured(0.8);
    await handle();
    expect(await getLock()).toMatchObject({ locked: true, reason: 'r2ClassA em 80% da cota' });
    const [run] = await db.select().from(schema.pipelineRuns);
    expect(run).toMatchObject({
      id: runId,
      status: 'failed',
      error: 'pausada pela trava de custo',
    });
    expect(worker.blocked).toBe(1);
  });

  it('3 medições seguidas com erro travam (falha fechada), sem snapshots', async () => {
    measure = async () => {
      throw new Error('Cloudflare fora do ar');
    };
    await handle();
    await handle();
    expect(await getLock()).toMatchObject({ locked: false, consecutiveFailures: 2 });
    await handle();
    expect(await getLock()).toMatchObject({
      locked: true,
      reason: 'medição indisponível',
      consecutiveFailures: 3,
    });
    expect(await db.select().from(schema.usageSnapshots)).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Cloudflare fora do ar'));
  });

  it('uma medição ok no meio zera o contador', async () => {
    measure = async () => {
      throw new Error('x');
    };
    await handle();
    await handle();
    measure = async () => measured(0.1);
    await handle();
    expect(await getLock()).toMatchObject({ locked: false, consecutiveFailures: 0 });
  });

  it('travada não destrava sozinha com a medição de volta abaixo de 80%', async () => {
    measure = async () => measured(0.9);
    await handle();
    measure = async () => measured(0.1);
    await handle();
    expect(await getLock()).toMatchObject({ locked: true, reason: 'r2ClassA em 90% da cota' });
    expect(worker.blocked).toBe(2);
  });
});
