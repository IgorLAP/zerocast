import type { INestApplication } from '@nestjs/common';
import type { Role } from '@zerocast/contracts';
import { users } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { seed } from '../db/seed.js';
import { testEnv } from '../testing/test-env.js';

const ORIGIN = 'http://localhost:3000';

describe('/me/demo-admin', () => {
  let app: INestApplication;
  let db: Database;
  let sessions: SessionsService;

  beforeEach(async () => {
    app = await createApp(testEnv());
    db = app.get<Database>(DB);
    sessions = app.get(SessionsService, { strict: false });
    await resetDb(db);
    await seed(db, {});
  });
  afterEach(async () => {
    await app.close();
  });

  async function cookieFor(role: Role, confirmed = true): Promise<{ id: string; cookie: string }> {
    const [user] = await db
      .insert(users)
      .values({
        email: `${role}@x.co`,
        passwordHash: 'x',
        role,
        emailConfirmedAt: confirmed ? new Date() : null,
      })
      .returning({ id: users.id });
    const { token } = await sessions.create(user!.id);
    return { id: user!.id, cookie: `zc_session=${token}` };
  }

  async function roleInDb(id: string): Promise<Role> {
    const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, id));
    return row!.role;
  }

  const call = (method: 'post' | 'delete', cookie?: string, origin: string | null = ORIGIN) => {
    const req = request(app.getHttpServer())[method]('/me/demo-admin');
    if (origin) req.set('Origin', origin);
    if (cookie) req.set('Cookie', cookie);
    return req;
  };

  describe('POST', () => {
    it('user com e-mail confirmado → demo_admin; devolve o Me', async () => {
      const { id, cookie } = await cookieFor('user');
      const res = await call('post', cookie);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id,
        email: 'user@x.co',
        role: 'demo_admin',
        emailConfirmed: true,
      });
      expect(await roleInDb(id)).toBe('demo_admin');
    });

    it('user sem e-mail confirmado → 403 email_not_confirmed e o papel fica', async () => {
      const { id, cookie } = await cookieFor('user', false);
      const res = await call('post', cookie);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        code: 'email_not_confirmed',
        message: 'Confirme seu e-mail para ver o painel admin.',
      });
      expect(await roleInDb(id)).toBe('user');
    });

    it('demo_admin → sem mudança', async () => {
      const { id, cookie } = await cookieFor('demo_admin');
      const res = await call('post', cookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ role: 'demo_admin' });
      expect(await roleInDb(id)).toBe('demo_admin');
    });

    it('admin → continua admin', async () => {
      const { id, cookie } = await cookieFor('admin');
      const res = await call('post', cookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ role: 'admin' });
      expect(await roleInDb(id)).toBe('admin');
    });

    it('a mesma sessão já vê demo_admin no GET /me', async () => {
      const { cookie } = await cookieFor('user');
      expect((await call('post', cookie)).status).toBe(200);
      const me = await request(app.getHttpServer()).get('/me').set('Cookie', cookie);
      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ role: 'demo_admin' });
    });

    it('demo_admin continua recebendo 403 ao liberar a trava de custo', async () => {
      const { cookie } = await cookieFor('user');
      expect((await call('post', cookie)).status).toBe(200);
      const res = await request(app.getHttpServer())
        .post('/admin/cost-lock/release')
        .set('Origin', ORIGIN)
        .set('Cookie', cookie);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden' });
    });
  });

  describe('DELETE', () => {
    it('demo_admin → user; devolve o Me', async () => {
      const { id, cookie } = await cookieFor('demo_admin');
      const res = await call('delete', cookie);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id,
        email: 'demo_admin@x.co',
        role: 'user',
        emailConfirmed: true,
      });
      expect(await roleInDb(id)).toBe('user');
    });

    it('user → sem mudança', async () => {
      const { id, cookie } = await cookieFor('user');
      const res = await call('delete', cookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ role: 'user' });
      expect(await roleInDb(id)).toBe('user');
    });

    it('admin → nunca é rebaixado', async () => {
      const { id, cookie } = await cookieFor('admin');
      const res = await call('delete', cookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ role: 'admin' });
      expect(await roleInDb(id)).toBe('admin');
    });
  });

  it.each(['post', 'delete'] as const)('%s sem sessão → 401', async (method) => {
    const res = await call(method);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'unauthenticated' });
  });

  it.each(['post', 'delete'] as const)(
    '%s sem Origin permitido → 403 e o papel fica',
    async (method) => {
      const role = method === 'post' ? 'user' : 'demo_admin';
      const { id, cookie } = await cookieFor(role);
      expect((await call(method, cookie, null)).status).toBe(403);
      expect((await call(method, cookie, 'https://evil.example')).status).toBe(403);
      expect(await roleInDb(id)).toBe(role);
    },
  );
});
