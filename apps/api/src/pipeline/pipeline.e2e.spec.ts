import type { INestApplication } from '@nestjs/common';
import { costLock, pipelineRenditions, pipelineRuns, sessions, users } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { resetDb, TEST_DATABASE_URL } from '../../test/setup-db.js';
import { hashPassword } from '../auth/password.js';
import { SessionsService } from '../auth/sessions.service.js';
import type { Env } from '../config/env.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { testEnv } from '../testing/test-env.js';
import { FakeWorkerInvoker, WORKER_INVOKER } from './worker-invoker.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'senha-segura-123';
const CLIP = 'spring-clip';
const OTHER_CLIP = 'sprite-fright-clip';
const THIRD_CLIP = 'cosmos-laundromat-clip';
const ALL_RENDITIONS = ['1080p', '360p', '480p', '720p'];
const HOUR = 3_600_000;

/**
 * Dispara as requisições com `pipeline_runs` travada (ACCESS EXCLUSIVE) por outra conexão e só
 * solta a trava quando todas estão esperando no Postgres: elas chegam à seção crítica juntas,
 * sem depender do acaso do agendamento. Sem o advisory lock do serviço, todas passariam.
 */
async function releasedTogether<T>(requests: PromiseLike<T>[]): Promise<T[]> {
  const gate = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await gate.connect();
  try {
    await gate.query('BEGIN');
    await gate.query('LOCK TABLE pipeline_runs IN ACCESS EXCLUSIVE MODE');
    const all = Promise.all(requests);
    const deadline = Date.now() + 10_000;
    for (;;) {
      const { rows } = await gate.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted',
      );
      if (rows[0]!.n >= requests.length) break;
      if (Date.now() > deadline) throw new Error('as requisições não chegaram à trava');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await gate.query('COMMIT');
    return await all;
  } finally {
    await gate.end();
  }
}

describe('pipeline de conversão', () => {
  let app: INestApplication;
  let db: Database;
  let worker: FakeWorkerInvoker;

  async function start(overrides: Partial<Env> = {}) {
    app = await createApp(testEnv(overrides));
    db = app.get<Database>(DB);
    worker = app.get<FakeWorkerInvoker>(WORKER_INVOKER, { strict: false });
    await resetDb(db);
  }

  beforeEach(async () => {
    await start();
  });
  afterEach(async () => {
    await app.close();
  });

  async function createUser(email: string, confirmed = true) {
    const [user] = await db
      .insert(users)
      .values({
        email,
        passwordHash: await hashPassword(PASSWORD),
        emailConfirmedAt: confirmed ? new Date() : null,
      })
      .returning({ id: users.id });
    const { token } = await app.get(SessionsService, { strict: false }).create(user!.id);
    return { id: user!.id, cookie: `zc_session=${token}` };
  }
  const http = () => request(app.getHttpServer());
  const createRun = (cookie?: string, clipSlug = CLIP) => {
    const req = http().post('/pipeline/runs').set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send({ clipSlug });
  };
  const getRun = (id: string, cookie: string) =>
    http().get(`/pipeline/runs/${id}`).set('Cookie', cookie);
  const getCurrent = (cookie: string) => http().get('/pipeline/runs/current').set('Cookie', cookie);
  const listRuns = (cookie: string) => http().get('/pipeline/runs').set('Cookie', cookie);
  const getStatus = (cookie: string) => http().get('/pipeline/status').set('Cookie', cookie);
  /** Runs de outra conta, criados direto no banco (contam na cota diária). */
  let seeded = 0;
  async function seedRuns(count: number, createdAt = new Date()) {
    const { id } = await createUser(`seed-${++seeded}@x.co`);
    await db.insert(pipelineRuns).values(
      Array.from({ length: count }, () => ({
        userId: id,
        clipSlug: CLIP,
        status: 'ready' as const,
        createdAt,
      })),
    );
  }
  const statuses = (results: { status: number }[]) => results.map((r) => r.status).sort();

  it('visitante → 401 nas rotas de sessão', async () => {
    expect((await createRun()).status).toBe(401);
    expect((await http().get('/pipeline/runs/current')).status).toBe(401);
    expect((await http().get('/pipeline/runs')).status).toBe(401);
    expect((await http().get('/pipeline/runs/00000000-0000-0000-0000-000000000000')).status).toBe(
      401,
    );
  });

  it('e-mail não confirmado → 403 email_not_confirmed', async () => {
    const { cookie } = await createUser('a@x.co', false);
    const res = await createRun(cookie);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'email_not_confirmed' });
    expect(await db.select().from(pipelineRuns)).toHaveLength(0);
  });

  it('clipe desconhecido → 400 unknown_clip', async () => {
    const { cookie } = await createUser('a@x.co');
    const res = await createRun(cookie, 'nao-existe');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'unknown_clip' });
  });

  it('clipe aposentado → 400 unknown_clip, sem criar run', async () => {
    const { cookie } = await createUser('a@x.co');
    const res = await createRun(cookie, 'sintel-clip');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'unknown_clip' });
    expect(await db.select().from(pipelineRuns)).toHaveLength(0);
  });

  it('corpo sem clipSlug → 400', async () => {
    const { cookie } = await createUser('a@x.co');
    const res = await http()
      .post('/pipeline/runs')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({});
    expect(res.status).toBe(400);
  });

  it('sucesso → 202, 4 convert com as qualidades certas e 4 renditions queued', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    const res = await createRun(cookie);
    expect(res.status).toBe(202);
    const runId: string = res.body.runId;
    expect(typeof runId).toBe('string');

    const converts = worker.calls.filter((c) => c.action === 'convert');
    expect(converts.every((c) => c.runId === runId)).toBe(true);
    expect(converts.map((c) => c.rendition).sort()).toEqual(ALL_RENDITIONS);

    const [run] = await db.select().from(pipelineRuns);
    expect(run).toMatchObject({ id: runId, userId, clipSlug: CLIP, status: 'queued' });
    const renditions = await db.select().from(pipelineRenditions);
    expect(renditions.map((r) => r.name).sort()).toEqual(ALL_RENDITIONS);
    expect(renditions.every((r) => r.status === 'queued' && r.runId === runId)).toBe(true);
  });

  it('segundo POST com run ativo → 409 run_in_progress com o mesmo runId', async () => {
    const { cookie } = await createUser('a@x.co');
    const first = await createRun(cookie);
    const second = await createRun(cookie);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'run_in_progress', runId: first.body.runId });
  });

  it('POSTs simultâneos da mesma conta → um 202 e os demais 409', async () => {
    const { cookie } = await createUser('a@x.co');
    const results = await releasedTogether(Array.from({ length: 6 }, () => createRun(cookie)));
    expect(statuses(results)).toEqual([202, 409, 409, 409, 409, 409]);
    expect(await db.select().from(pipelineRuns)).toHaveLength(1);
    expect(await db.select().from(pipelineRenditions)).toHaveLength(4);
  });

  it('run concluído não impede um novo (de outro clipe)', async () => {
    const { cookie } = await createUser('a@x.co');
    const first = await createRun(cookie);
    await db.update(pipelineRuns).set({ status: 'ready', readyAt: new Date() });
    const second = await createRun(cookie, OTHER_CLIP);
    expect(second.status).toBe(202);
    expect(second.body.runId).not.toBe(first.body.runId);
  });

  it('21º run do dia → 429 daily_quota; runs de ontem não contam', async () => {
    await seedRuns(5, new Date(Date.now() - 25 * HOUR));
    await seedRuns(20);
    const { cookie } = await createUser('a@x.co');
    const res = await createRun(cookie);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: 'daily_quota' });
  });

  it('com 19 já criados, POSTs simultâneos de contas diferentes → um 202 e os demais 429', async () => {
    await seedRuns(19);
    const accounts = await Promise.all(
      Array.from({ length: 6 }, (_, i) => createUser(`u${i}@x.co`)),
    );
    const results = await releasedTogether(accounts.map((a) => createRun(a.cookie)));
    expect(statuses(results)).toEqual([202, 429, 429, 429, 429, 429]);
    expect(await db.select().from(pipelineRuns)).toHaveLength(20);
  });

  it('trava de custo ativa → 423 cost_lock e status.locked=true', async () => {
    await db.update(costLock).set({ locked: true, reason: 'limite', lockedAt: new Date() });
    const { cookie } = await createUser('a@x.co');
    const res = await createRun(cookie);
    expect(res.status).toBe(423);
    expect(res.body).toMatchObject({ code: 'cost_lock' });
    const status = await http().get('/pipeline/status');
    expect(status.body).toMatchObject({ locked: true });
    expect(worker.calls).toHaveLength(0);
  });

  it('falha do invoker.convert → 502 worker_unavailable e run failed com motivo', async () => {
    const { cookie } = await createUser('a@x.co');
    const original = worker.convert.bind(worker);
    vi.spyOn(worker, 'convert').mockImplementation((runId, rendition) =>
      rendition === '720p' ? Promise.reject(new Error('lambda fora')) : original(runId, rendition),
    );
    const res = await createRun(cookie);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ code: 'worker_unavailable' });
    const [run] = await db.select().from(pipelineRuns);
    expect(run).toMatchObject({ status: 'failed', error: 'o worker não pôde ser acionado' });
    const renditions = await db.select().from(pipelineRenditions);
    expect(renditions.every((r) => r.status === 'failed')).toBe(true);
    // O run falho não bloqueia uma nova tentativa.
    vi.mocked(worker.convert).mockRestore();
    expect((await createRun(cookie)).status).toBe(202);
  });

  it('GET do próprio run → 200 com o raio-x', async () => {
    const { cookie } = await createUser('a@x.co');
    const { runId } = (await createRun(cookie)).body;
    const res = await getRun(runId, cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: runId,
      clipSlug: CLIP,
      status: 'queued',
      error: null,
      readyAt: null,
      masterUrlPath: null,
      expired: false,
      assembling: false,
    });
    expect(res.body.renditions.map((r: { name: string }) => r.name)).toEqual([
      '360p',
      '480p',
      '720p',
      '1080p',
    ]);
    expect(res.body.renditions[0]).toEqual({
      name: '360p',
      status: 'queued',
      queuedMs: null,
      startedAt: null,
      finishedAt: null,
      durationMs: null,
      outputBytes: null,
      segmentCount: null,
      error: null,
    });
  });

  it('GET de run alheio ou de id inválido → 404', async () => {
    const a = await createUser('a@x.co');
    const b = await createUser('b@x.co');
    const { runId } = (await createRun(a.cookie)).body;
    const res = await getRun(runId, b.cookie);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found' });
    expect((await getRun('nao-e-uuid', a.cookie)).status).toBe(404);
  });

  it('GET com rendition vencida → failed "tempo esgotado" e assemble chamado', async () => {
    const { cookie } = await createUser('a@x.co');
    const { runId } = (await createRun(cookie)).body;
    await db
      .update(pipelineRuns)
      .set({ createdAt: new Date(Date.now() - 16 * 60_000) })
      .where(eq(pipelineRuns.id, runId));
    const res = await getRun(runId, cookie);
    expect(res.status).toBe(200);
    for (const r of res.body.renditions) {
      expect(r).toMatchObject({ status: 'failed', error: 'tempo esgotado' });
    }
    expect(worker.calls).toContainEqual({ action: 'assemble', runId });
  });

  it('falha do invoker.assemble não derruba o GET', async () => {
    const { cookie } = await createUser('a@x.co');
    const { runId } = (await createRun(cookie)).body;
    await db
      .update(pipelineRuns)
      .set({ createdAt: new Date(Date.now() - 16 * 60_000) })
      .where(eq(pipelineRuns.id, runId));
    vi.spyOn(worker, 'assemble').mockRejectedValue(new Error('lambda fora'));
    expect((await getCurrent(cookie)).status).toBe(200);
    expect(worker.assemble).toHaveBeenCalledWith(runId);
  });

  it('GET current → null sem run; o mais recente; null se concluído há mais de 24 h', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    const none = await getCurrent(cookie);
    expect(none.status).toBe(200);
    expect(none.body).toBeNull();

    await db.insert(pipelineRuns).values({
      userId,
      clipSlug: CLIP,
      status: 'ready',
      createdAt: new Date(Date.now() - 30 * HOUR),
      readyAt: new Date(Date.now() - 29 * HOUR),
    });
    expect((await getCurrent(cookie)).body).toBeNull();

    const { runId } = (await createRun(cookie)).body;
    const current = await getCurrent(cookie);
    expect(current.body).toMatchObject({ id: runId, status: 'queued' });

    await db.update(pipelineRuns).set({ status: 'failed', error: 'x' });
    expect((await getCurrent(cookie)).body).toMatchObject({ id: runId, status: 'failed' });
  });

  it('GET /pipeline/runs → runs da conta nas últimas 24 h, do mais novo ao mais antigo', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    const empty = await listRuns(cookie);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ runs: [] });

    const other = await createUser('b@x.co');
    await createRun(other.cookie);
    const [old, failed, ready] = await db
      .insert(pipelineRuns)
      .values([
        {
          userId,
          clipSlug: CLIP,
          status: 'ready' as const,
          createdAt: new Date(Date.now() - 25 * HOUR),
          readyAt: new Date(Date.now() - 25 * HOUR + 60_000),
        },
        {
          userId,
          clipSlug: OTHER_CLIP,
          status: 'failed' as const,
          error: 'x',
          createdAt: new Date(Date.now() - 3 * HOUR),
        },
        {
          userId,
          clipSlug: CLIP,
          status: 'ready' as const,
          createdAt: new Date(Date.now() - 2 * HOUR),
          readyAt: new Date(Date.now() - 2 * HOUR + 60_000),
        },
      ])
      .returning({ id: pipelineRuns.id });
    const { runId } = (await createRun(cookie, THIRD_CLIP)).body;

    const res = await listRuns(cookie);
    expect(res.status).toBe(200);
    expect(res.body.runs.map((r: { id: string }) => r.id)).toEqual([runId, ready!.id, failed!.id]);
    expect(res.body.runs.map((r: { id: string }) => r.id)).not.toContain(old!.id);
    // Cada item no mesmo formato do raio-x.
    for (const item of res.body.runs) {
      expect(item).toEqual((await getRun(item.id, cookie)).body);
    }
    expect(res.body.runs[1]).toMatchObject({
      status: 'ready',
      masterUrlPath: `m/demo-${ready!.id}/master.m3u8`,
      expired: false,
    });
  });

  it('GET /pipeline/runs → no máximo 10 runs', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    await db.insert(pipelineRuns).values(
      Array.from({ length: 12 }, (_, i) => ({
        userId,
        clipSlug: CLIP,
        status: 'failed' as const,
        createdAt: new Date(Date.now() - (i + 1) * 60_000),
      })),
    );
    expect((await listRuns(cookie)).body.runs).toHaveLength(10);
  });

  it('GET /pipeline/runs vence renditions paradas antes de listar', async () => {
    const { cookie } = await createUser('a@x.co');
    const { runId } = (await createRun(cookie)).body;
    await db
      .update(pipelineRuns)
      .set({ createdAt: new Date(Date.now() - 16 * 60_000) })
      .where(eq(pipelineRuns.id, runId));
    const [item] = (await listRuns(cookie)).body.runs;
    for (const r of item.renditions) {
      expect(r).toMatchObject({ status: 'failed', error: 'tempo esgotado' });
    }
    expect(worker.calls).toContainEqual({ action: 'assemble', runId });
  });

  it('GET /pipeline/status → público, dailyRemaining correto', async () => {
    const empty = await http().get('/pipeline/status');
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({
      locked: false,
      dailyRemaining: 20,
      accountRemaining: null,
      convertedToday: [],
    });
    await seedRuns(3, new Date(Date.now() - 25 * HOUR));
    await seedRuns(7);
    expect((await http().get('/pipeline/status')).body).toEqual({
      locked: false,
      dailyRemaining: 13,
      accountRemaining: null,
      convertedToday: [],
    });
    await seedRuns(15);
    expect((await http().get('/pipeline/status')).body.dailyRemaining).toBe(0);
  });

  it('GET /pipeline/status com sessão → accountRemaining e convertedToday da conta', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    const fresh = await getStatus(cookie);
    expect(fresh.status).toBe(200);
    expect(fresh.body).toEqual({
      locked: false,
      dailyRemaining: 20,
      accountRemaining: 3,
      convertedToday: [],
    });
    await seedRuns(4); // outra conta: não mexe no limite desta
    await db.insert(pipelineRuns).values([
      { userId, clipSlug: CLIP, status: 'ready', createdAt: new Date(Date.now() - 25 * HOUR) },
      { userId, clipSlug: CLIP, status: 'ready' },
      { userId, clipSlug: OTHER_CLIP, status: 'failed', error: 'x' },
    ]);
    expect((await getStatus(cookie)).body).toEqual({
      locked: false,
      dailyRemaining: 14,
      accountRemaining: 1,
      convertedToday: [CLIP],
    });
    await db.insert(pipelineRuns).values({ userId, clipSlug: OTHER_CLIP, status: 'ready' });
    const spent = (await getStatus(cookie)).body;
    expect(spent.accountRemaining).toBe(0);
    expect([...spent.convertedToday].sort()).toEqual([CLIP, OTHER_CLIP].sort());
  });

  it('GET /pipeline/status com sessão inválida ou expirada → 200 como visitante', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - HOUR) });
    await db.insert(pipelineRuns).values({ userId, clipSlug: CLIP, status: 'ready' });
    for (const c of [cookie, 'zc_session=token-que-nao-existe']) {
      const res = await getStatus(c);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        locked: false,
        dailyRemaining: 19,
        accountRemaining: null,
        convertedToday: [],
      });
    }
  });

  it('4º run da conta no dia → 429 account_daily_quota; runs falhos contam; outra conta segue', async () => {
    const a = await createUser('a@x.co');
    await db.insert(pipelineRuns).values([
      {
        userId: a.id,
        clipSlug: CLIP,
        status: 'ready',
        createdAt: new Date(Date.now() - 25 * HOUR),
      },
      { userId: a.id, clipSlug: CLIP, status: 'failed', error: 'x' },
      { userId: a.id, clipSlug: CLIP, status: 'failed', error: 'x' },
    ]);
    expect((await createRun(a.cookie, OTHER_CLIP)).status).toBe(202);
    await db
      .update(pipelineRuns)
      .set({ status: 'ready', readyAt: new Date() })
      .where(eq(pipelineRuns.status, 'queued'));
    const res = await createRun(a.cookie, THIRD_CLIP);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({
      code: 'account_daily_quota',
      message: 'Você já usou as 3 conversões de hoje. Volte amanhã.',
    });
    const b = await createUser('b@x.co');
    expect((await createRun(b.cookie)).status).toBe(202);
  });

  it('GET /pipeline/status com sessão a renovar → Set-Cookie com a nova validade', async () => {
    const { cookie } = await createUser('a@x.co');
    await db.update(sessions).set({ lastSeenAt: new Date(Date.now() - 2 * 86_400_000) });
    const res = await getStatus(cookie);
    expect(res.status).toBe(200);
    const [session] = await db.select().from(sessions);
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join('; ');
    expect(setCookie).toContain(cookie);
    expect(setCookie).toContain(`Expires=${session!.expiresAt.toUTCString()}`);
  });

  it('runs falhos por worker indisponível ou trava de custo não contam no limite da conta', async () => {
    const a = await createUser('a@x.co');
    const failed = (error: string) => ({
      userId: a.id,
      clipSlug: CLIP,
      status: 'failed' as const,
      error,
    });
    await db
      .insert(pipelineRuns)
      .values([
        failed('o worker não pôde ser acionado'),
        failed('o worker não pôde ser acionado'),
        failed('pausada pela trava de custo'),
        failed('tempo esgotado'),
        failed('tempo esgotado'),
      ]);
    // Na cota global, todos contam: ela protege o custo, não a conta.
    expect((await getStatus(a.cookie)).body).toMatchObject({
      accountRemaining: 1,
      dailyRemaining: 15,
    });
    expect((await createRun(a.cookie)).status).toBe(202);
    expect((await getStatus(a.cookie)).body).toMatchObject({ accountRemaining: 0 });
  });

  it('502 worker_unavailable devolve a conversão da conta', async () => {
    const { cookie } = await createUser('a@x.co');
    vi.spyOn(worker, 'convert').mockRejectedValue(new Error('lambda fora'));
    expect((await createRun(cookie)).status).toBe(502);
    expect((await getStatus(cookie)).body).toMatchObject({ accountRemaining: 3 });
  });

  it('limite da conta vem antes da cota global', async () => {
    const a = await createUser('a@x.co');
    await db.insert(pipelineRuns).values(
      Array.from({ length: 3 }, () => ({
        userId: a.id,
        clipSlug: CLIP,
        status: 'failed' as const,
        error: 'x',
      })),
    );
    await seedRuns(17);
    const res = await createRun(a.cookie);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: 'account_daily_quota' });
  });

  it('mesmo clipe já pronto hoje → 409 clip_already_converted; após falha ou ontem, permitido', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    await db.insert(pipelineRuns).values([
      { userId, clipSlug: CLIP, status: 'ready', createdAt: new Date(Date.now() - 25 * HOUR) },
      { userId, clipSlug: OTHER_CLIP, status: 'failed', error: 'x' },
    ]);
    // Pronto ontem não bloqueia; falho hoje também não.
    expect((await createRun(cookie, CLIP)).status).toBe(202);
    await db
      .update(pipelineRuns)
      .set({ status: 'ready', readyAt: new Date() })
      .where(eq(pipelineRuns.status, 'queued'));
    const again = await createRun(cookie, CLIP);
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({
      code: 'clip_already_converted',
      message: 'Você já converteu este clipe hoje. Escolha outro ou volte amanhã.',
    });
    expect((await createRun(cookie, OTHER_CLIP)).status).toBe(202);
  });

  it('clipe já convertido vem antes do limite da conta', async () => {
    const { id: userId, cookie } = await createUser('a@x.co');
    await db.insert(pipelineRuns).values(
      [CLIP, OTHER_CLIP, THIRD_CLIP].map((clipSlug) => ({
        userId,
        clipSlug,
        status: 'ready' as const,
      })),
    );
    const res = await createRun(cookie, CLIP);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'clip_already_converted' });
  });

  it('exclusão de conta → runs e renditions somem', async () => {
    const { cookie } = await createUser('a@x.co');
    await createRun(cookie);
    const res = await http()
      .delete('/me')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ password: PASSWORD });
    expect(res.status).toBe(204);
    expect(await db.select().from(pipelineRuns)).toHaveLength(0);
    expect(await db.select().from(pipelineRenditions)).toHaveLength(0);
  });

  it('FAKE_WORKER_AUTOCOMPLETE: conclui as 4 qualidades e fecha o run', async () => {
    await app.close();
    await start({ fakeWorkerAutocomplete: true });
    const { cookie } = await createUser('a@x.co');
    const { runId } = (await createRun(cookie)).body;
    const res = await getRun(runId, cookie);
    expect(res.body).toMatchObject({
      status: 'ready',
      masterUrlPath: `m/demo-${runId}/master.m3u8`,
      expired: false,
      assembling: false,
    });
    // Linha do tempo coerente: criado ≤ iniciada; concluída = iniciada + duração ≤ pronto.
    const createdAt = Date.parse(res.body.createdAt);
    const readyAt = Date.parse(res.body.readyAt);
    for (const r of res.body.renditions) {
      expect(r.status).toBe('done');
      expect(r.durationMs).toBeGreaterThan(0);
      expect(r.outputBytes).toBeGreaterThan(0);
      expect(r.segmentCount).toBeGreaterThan(0);
      expect(r.queuedMs).toBeGreaterThanOrEqual(0);
      const startedAt = Date.parse(r.startedAt);
      const finishedAt = Date.parse(r.finishedAt);
      expect(startedAt).toBeGreaterThanOrEqual(createdAt);
      expect(finishedAt - startedAt).toBe(r.durationMs);
      expect(readyAt).toBeGreaterThanOrEqual(finishedAt);
    }
  });
});
