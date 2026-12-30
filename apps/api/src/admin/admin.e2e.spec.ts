import type { INestApplication } from '@nestjs/common';
import type {
  AdminOverview,
  AdminRunList,
  AdminRunView,
  AdminUsage,
  Role,
} from '@zerocast/contracts';
import { costLock, pipelineRenditions, pipelineRuns, usageSnapshots, users } from '@zerocast/db';
import { LADDER } from '@zerocast/hls';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { type FakeWorkerInvoker, WORKER_INVOKER } from '../pipeline/worker-invoker.js';
import { testEnv } from '../testing/test-env.js';

const ORIGIN = 'http://localhost:3000';
const HOUR = 3_600_000;

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
function startOfUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

describe('painel admin: visão geral e consumo', () => {
  let app: INestApplication;
  let db: Database;

  beforeEach(async () => {
    app = await createApp(testEnv());
    db = app.get<Database>(DB);
    await resetDb(db);
  });
  afterEach(async () => {
    await app.close();
  });

  async function createUser(email: string, role: Role = 'user'): Promise<string> {
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash: 'x', role })
      .returning({ id: users.id });
    return user!.id;
  }
  async function sessionFor(userId: string): Promise<string> {
    const { token } = await app.get(SessionsService, { strict: false }).create(userId);
    return `zc_session=${token}`;
  }
  async function cookieFor(role: Role): Promise<string> {
    return sessionFor(await createUser(`${role}@x.co`, role));
  }
  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path).set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send();
  };

  describe.each(['/admin/overview', '/admin/usage', '/admin/runs'])('%s: acesso', (path) => {
    it('sem sessão → 401', async () => {
      const res = await get(path);
      expect(res.status).toBe(401);
    });

    it('user → 403 forbidden', async () => {
      const res = await get(path, await cookieFor('user'));
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden' });
    });

    it.each<Role>(['admin', 'demo_admin'])('%s → 200 sem cache', async (role) => {
      const res = await get(path, await cookieFor(role));
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('GET /admin/overview', () => {
    it('sem dados: consumo vazio, trava desligada e nenhum run', async () => {
      const res = await get('/admin/overview', await cookieFor('admin'));
      expect(res.body).toEqual<AdminOverview>({
        usage: [],
        lock: {
          locked: false,
          reason: null,
          lockedAt: null,
          releasedAt: null,
          consecutiveFailures: 0,
        },
        runs: { active: 0, today: 0 },
      });
    });

    it('devolve só o snapshot mais recente de cada métrica, na ordem da guard, com o percentual', async () => {
      const now = Date.now();
      const latest = new Date(now - HOUR);
      await db.insert(usageSnapshots).values([
        { metric: 'r2ClassA', value: 1, limit: 3, takenAt: latest, source: 'cloudflare' },
        {
          metric: 'lambdaRequests',
          value: 850_000,
          limit: 1_000_000,
          takenAt: latest,
          source: 'aws',
        },
        {
          metric: 'lambdaRequests',
          value: 100_000,
          limit: 1_000_000,
          takenAt: new Date(now - 2 * HOUR),
          source: 'aws',
        },
      ]);

      const res = await get('/admin/overview', await cookieFor('demo_admin'));
      expect((res.body as AdminOverview).usage).toEqual([
        {
          metric: 'lambdaRequests',
          value: 850_000,
          limit: 1_000_000,
          percent: 85,
          takenAt: latest.toISOString(),
        },
        { metric: 'r2ClassA', value: 1, limit: 3, percent: 33.3, takenAt: latest.toISOString() },
      ]);
    });

    it('reflete o estado da trava', async () => {
      const lockedAt = new Date(Date.now() - HOUR);
      await db
        .update(costLock)
        .set({ locked: true, reason: 'medição indisponível', lockedAt, consecutiveFailures: 3 });

      const res = await get('/admin/overview', await cookieFor('admin'));
      expect((res.body as AdminOverview).lock).toEqual({
        locked: true,
        reason: 'medição indisponível',
        lockedAt: lockedAt.toISOString(),
        releasedAt: null,
        consecutiveFailures: 3,
      });
    });

    it('conta runs ativos de todas as contas e os criados desde 00:00 UTC', async () => {
      const ana = await createUser('ana@x.co');
      const bia = await createUser('bia@x.co');
      const yesterday = new Date(startOfUtcDay(new Date()).getTime() - HOUR);
      await db.insert(pipelineRuns).values([
        { userId: ana, clipSlug: 'a', status: 'queued' },
        { userId: bia, clipSlug: 'b', status: 'processing' },
        { userId: ana, clipSlug: 'c', status: 'ready' },
        { userId: bia, clipSlug: 'd', status: 'failed' },
        { userId: ana, clipSlug: 'e', status: 'failed', createdAt: yesterday },
      ]);

      const res = await get('/admin/overview', await cookieFor('admin'));
      expect((res.body as AdminOverview).runs).toEqual({ active: 2, today: 4 });
    });

    it('aplica o timeout antes de contar: run travado não segura a Visão geral pollando', async () => {
      // Com o worker falso concluindo a montagem, o run vencido fecha como `failed` na hora.
      await app.close();
      app = await createApp(testEnv({ fakeWorkerAutocomplete: true }));
      db = app.get<Database>(DB);
      const ana = await createUser('ana@x.co');
      const [run] = await db
        .insert(pipelineRuns)
        .values({
          userId: ana,
          clipSlug: 'travado',
          status: 'queued',
          createdAt: new Date(Date.now() - 16 * 60_000),
        })
        .returning({ id: pipelineRuns.id });
      await db
        .insert(pipelineRenditions)
        .values(LADDER.map((r) => ({ runId: run!.id, name: r.name })));
      const worker = app.get<FakeWorkerInvoker>(WORKER_INVOKER, { strict: false });

      const res = await get('/admin/overview', await cookieFor('demo_admin'));

      expect(res.status).toBe(200);
      expect((res.body as AdminOverview).runs).toEqual({ active: 0, today: 1 });
      expect(worker.calls).toContainEqual({ action: 'assemble', runId: run!.id });
    });
  });

  describe('GET /admin/usage', () => {
    it('sem snapshots: uma série vazia por métrica, com limite 0', async () => {
      const res = await get('/admin/usage', await cookieFor('admin'));
      const body = res.body as AdminUsage;
      expect(body.from).toBe(startOfUtcMonth(new Date()).toISOString());
      expect(body.series).toEqual([
        { metric: 'lambdaRequests', limit: 0, points: [] },
        { metric: 'lambdaGbSeconds', limit: 0, points: [] },
        { metric: 'sqsRequests', limit: 0, points: [] },
        { metric: 'r2StorageGb', limit: 0, points: [] },
        { metric: 'r2ClassA', limit: 0, points: [] },
        { metric: 'r2ClassB', limit: 0, points: [] },
      ]);
    });

    it('ignora o mês anterior, ordena os pontos e usa o limite do snapshot mais recente', async () => {
      const now = new Date();
      const monthStart = startOfUtcMonth(now);
      const lastMonth = new Date(monthStart.getTime() - HOUR);
      await db.insert(usageSnapshots).values([
        { metric: 'sqsRequests', value: 30, limit: 2_000, takenAt: now, source: 'aws' },
        { metric: 'sqsRequests', value: 10, limit: 1_000, takenAt: monthStart, source: 'aws' },
        { metric: 'sqsRequests', value: 999, limit: 1_000, takenAt: lastMonth, source: 'aws' },
      ]);

      const res = await get('/admin/usage', await cookieFor('demo_admin'));
      const sqs = (res.body as AdminUsage).series.find((s) => s.metric === 'sqsRequests');
      expect(sqs).toEqual({
        metric: 'sqsRequests',
        limit: 2_000,
        points: [
          { takenAt: monthStart.toISOString(), value: 10 },
          { takenAt: now.toISOString(), value: 30 },
        ],
      });
    });
  });

  describe('GET /admin/runs e /admin/runs/:id', () => {
    const OTHER = 'rafael@gmail.com';
    const MASKED = 'r*****@gmail.com';

    async function seedTwoAccounts() {
      const demoId = await createUser('demo@x.co', 'demo_admin');
      const otherId = await createUser(OTHER);
      const now = Date.now();
      const [own, other] = await db
        .insert(pipelineRuns)
        .values([
          { userId: demoId, clipSlug: 'own', status: 'ready', createdAt: new Date(now - HOUR) },
          { userId: otherId, clipSlug: 'other', status: 'processing', createdAt: new Date(now) },
        ])
        .returning({ id: pipelineRuns.id });
      await db.insert(pipelineRenditions).values([
        { runId: other!.id, name: '1080p', status: 'done' },
        { runId: other!.id, name: '360p', status: 'processing' },
      ]);
      return { demoId, otherId, ownRunId: own!.id, otherRunId: other!.id };
    }

    it('demo_admin: próprio e-mail inteiro, o da outra conta mascarado, nunca o completo', async () => {
      const { demoId, ownRunId, otherRunId } = await seedTwoAccounts();

      const res = await get('/admin/runs', await sessionFor(demoId));
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const { runs } = res.body as AdminRunList;
      expect(runs.map((r) => [r.id, r.accountEmail])).toEqual([
        [otherRunId, MASKED],
        [ownRunId, 'demo@x.co'],
      ]);
      expect(res.text).not.toContain(OTHER);
      expect(res.text).not.toContain('rafael');
    });

    it('admin: os dois e-mails inteiros, no formato do raio-x', async () => {
      const { ownRunId, otherRunId } = await seedTwoAccounts();

      const res = await get('/admin/runs', await cookieFor('admin'));
      const { runs } = res.body as AdminRunList;
      expect(runs.map((r) => [r.id, r.accountEmail])).toEqual([
        [otherRunId, OTHER],
        [ownRunId, 'demo@x.co'],
      ]);
      expect(runs[0]).toMatchObject<Partial<AdminRunView>>({
        clipSlug: 'other',
        status: 'processing',
        masterUrlPath: null,
      });
      expect(runs[0]!.renditions.map((r) => [r.name, r.status])).toEqual([
        ['360p', 'processing'],
        ['1080p', 'done'],
      ]);
    });

    it('no máximo 50, do mais novo para o mais antigo, sem os de mais de 24 h', async () => {
      const ana = await createUser('ana@x.co');
      const now = Date.now();
      await db.insert(pipelineRuns).values([
        ...Array.from({ length: 55 }, (_, i) => ({
          userId: ana,
          clipSlug: `c${i}`,
          status: 'failed' as const,
          createdAt: new Date(now - (i + 1) * 60_000),
        })),
        { userId: ana, clipSlug: 'velho', status: 'ready', createdAt: new Date(now - 25 * HOUR) },
      ]);

      const res = await get('/admin/runs', await cookieFor('admin'));
      const { runs } = res.body as AdminRunList;
      expect(runs).toHaveLength(50);
      expect(runs.map((r) => r.clipSlug)).toEqual(Array.from({ length: 50 }, (_, i) => `c${i}`));
    });

    it('run de 25 h atrás fica de fora', async () => {
      const ana = await createUser('ana@x.co');
      await db.insert(pipelineRuns).values([
        {
          userId: ana,
          clipSlug: 'velho',
          status: 'ready',
          createdAt: new Date(Date.now() - 25 * HOUR),
        },
      ]);

      const res = await get('/admin/runs', await cookieFor('admin'));
      expect(res.body).toEqual<AdminRunList>({ runs: [] });
    });

    it('/admin/runs/:id de outra conta: 200 com máscara para demo_admin', async () => {
      const { demoId, otherRunId } = await seedTwoAccounts();

      const res = await get(`/admin/runs/${otherRunId}`, await sessionFor(demoId));
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject<Partial<AdminRunView>>({
        id: otherRunId,
        clipSlug: 'other',
        accountEmail: MASKED,
      });
      expect((res.body as AdminRunView).renditions).toHaveLength(2);
      expect(res.text).not.toContain(OTHER);
    });

    it('/admin/runs/:id: admin vê o e-mail inteiro; o próprio run do demo_admin sai inteiro', async () => {
      const { demoId, ownRunId, otherRunId } = await seedTwoAccounts();

      const asAdmin = await get(`/admin/runs/${otherRunId}`, await cookieFor('admin'));
      expect((asAdmin.body as AdminRunView).accountEmail).toBe(OTHER);
      const own = await get(`/admin/runs/${ownRunId}`, await sessionFor(demoId));
      expect((own.body as AdminRunView).accountEmail).toBe('demo@x.co');
    });

    it('/admin/runs/:id: user → 403', async () => {
      const { otherRunId } = await seedTwoAccounts();
      const res = await get(`/admin/runs/${otherRunId}`, await cookieFor('user'));
      expect(res.status).toBe(403);
    });

    async function seedStaleRun(): Promise<string> {
      const ana = await createUser('ana@x.co');
      const [run] = await db
        .insert(pipelineRuns)
        .values({
          userId: ana,
          clipSlug: 'travado',
          status: 'processing',
          createdAt: new Date(Date.now() - 16 * 60_000),
        })
        .returning({ id: pipelineRuns.id });
      await db
        .insert(pipelineRenditions)
        .values(LADDER.map((r) => ({ runId: run!.id, name: r.name })));
      return run!.id;
    }

    it.each([
      ['/admin/runs', () => '/admin/runs'],
      ['/admin/runs/:id', (id: string) => `/admin/runs/${id}`],
    ])(
      '%s aplica o timeout: rendition vencida sai failed e a montagem é acionada',
      async (_, path) => {
        const runId = await seedStaleRun();
        const worker = app.get<FakeWorkerInvoker>(WORKER_INVOKER, { strict: false });

        const res = await get(path(runId), await cookieFor('demo_admin'));
        expect(res.status).toBe(200);
        const view = (res.body as AdminRunList).runs?.[0] ?? (res.body as AdminRunView);
        expect(view.id).toBe(runId);
        expect(view.renditions).toHaveLength(LADDER.length);
        for (const r of view.renditions) {
          expect(r).toMatchObject({ status: 'failed', error: 'tempo esgotado' });
        }
        expect(worker.calls).toContainEqual({ action: 'assemble', runId });
      },
    );

    it.each([
      ['inexistente', '00000000-0000-4000-8000-000000000000'],
      ['inválido', 'nao-e-uuid'],
    ])('/admin/runs/:id com id %s → 404 not_found', async (_, id) => {
      const res = await get(`/admin/runs/${id}`, await cookieFor('admin'));
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'not_found' });
    });
  });
});
