import type { INestApplication } from '@nestjs/common';
import type { AdminOverview, AdminUsage, Role } from '@zerocast/contracts';
import { costLock, pipelineRuns, usageSnapshots, users } from '@zerocast/db';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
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
  async function cookieFor(role: Role): Promise<string> {
    const userId = await createUser(`${role}@x.co`, role);
    const { token } = await app.get(SessionsService, { strict: false }).create(userId);
    return `zc_session=${token}`;
  }
  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(path).set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send();
  };

  describe.each(['/admin/overview', '/admin/usage'])('%s: acesso', (path) => {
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
});
