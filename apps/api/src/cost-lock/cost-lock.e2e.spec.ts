import type { INestApplication } from '@nestjs/common';
import type { Role } from '@zerocast/contracts';
import { costLock, users } from '@zerocast/db';
import pg from 'pg';
import request from 'supertest';
import { resetDb, TEST_DATABASE_URL } from '../../test/setup-db.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { testEnv } from '../testing/test-env.js';
import { FakeWorkerConcurrency, WORKER_CONCURRENCY } from './worker-concurrency.js';

const ORIGIN = 'http://localhost:3000';

describe('liberação manual da trava de custo', () => {
  let app: INestApplication;
  let db: Database;
  let concurrency: FakeWorkerConcurrency;

  beforeEach(async () => {
    app = await createApp(testEnv());
    db = app.get<Database>(DB);
    concurrency = app.get<FakeWorkerConcurrency>(WORKER_CONCURRENCY, { strict: false });
    await resetDb(db);
    await db
      .update(costLock)
      .set({ locked: true, reason: 'cota 80%', lockedAt: new Date(), consecutiveFailures: 3 });
  });
  afterEach(async () => {
    await app.close();
  });

  async function cookieFor(role: Role): Promise<string> {
    const [user] = await db
      .insert(users)
      .values({ email: `${role}@x.co`, passwordHash: 'x', role })
      .returning({ id: users.id });
    const { token } = await app.get(SessionsService, { strict: false }).create(user!.id);
    return `zc_session=${token}`;
  }
  const release = (cookie?: string) => {
    const req = request(app.getHttpServer()).post('/admin/cost-lock/release').set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send();
  };
  const status = () => request(app.getHttpServer()).get('/pipeline/status');

  it('sem sessão → 401', async () => {
    expect((await release()).status).toBe(401);
  });

  it.each<Role>(['user', 'demo_admin'])('%s → 403 e a trava continua', async (role) => {
    const res = await release(await cookieFor(role));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden' });
    expect(concurrency.calls).toEqual([]);
    expect((await status()).body).toMatchObject({ locked: true });
  });

  it('admin → 204, destrava, zera as falhas e restaura a concorrência (8)', async () => {
    const res = await release(await cookieFor('admin'));
    expect(res.status).toBe(204);
    expect(concurrency.calls).toEqual([8]);
    expect((await status()).body).toMatchObject({ locked: false });
    const [row] = await db.select().from(costLock);
    expect(row).toMatchObject({ locked: false, consecutiveFailures: 0 });
    expect(row!.releasedAt).toBeInstanceOf(Date);
  });

  it('falha ao restaurar a concorrência → 502 e a trava continua ativa', async () => {
    concurrency.failWith = new Error('Lambda indisponível');
    const res = await release(await cookieFor('admin'));
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ code: 'worker_unavailable' });
    expect((await status()).body).toMatchObject({ locked: true });
    const [row] = await db.select().from(costLock);
    expect(row).toMatchObject({ locked: true, consecutiveFailures: 3, releasedAt: null });
  });

  it('espera a guard soltar a linha da trava antes de mexer na concorrência', async () => {
    const cookie = await cookieFor('admin');
    const guard = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await guard.connect();
    try {
      await guard.query('BEGIN');
      await guard.query('SELECT 1 FROM cost_lock WHERE id = 1 FOR UPDATE');
      const pending = release(cookie).then((res) => res);
      const deadline = Date.now() + 10_000;
      for (;;) {
        const { rows } = await guard.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted',
        );
        if (rows[0]!.n > 0) break;
        if (Date.now() > deadline) throw new Error('a liberação não esperou pela linha da trava');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(concurrency.calls).toEqual([]);
      await guard.query('COMMIT');
      expect((await pending).status).toBe(204);
      expect(concurrency.calls).toEqual([8]);
    } finally {
      await guard.end();
    }
  });
});
