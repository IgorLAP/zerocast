import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { hashPassword } from '../auth/password.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { films, users, watchlist } from '../db/schema.js';
import { seed } from '../db/seed.js';
import { testEnv } from '../testing/test-env.js';

const ORIGIN = 'http://localhost:3000';

describe('minha lista', () => {
  let app: INestApplication;
  let db: Database;

  beforeEach(async () => {
    app = await createApp(testEnv());
    db = app.get<Database>(DB);
    await resetDb(db);
    await seed(db, {});
  });
  afterEach(async () => {
    await app.close();
  });

  async function userCookie(email: string) {
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash: await hashPassword('senha-segura-123') })
      .returning({ id: users.id });
    const { token } = await app.get(SessionsService, { strict: false }).create(user!.id);
    return `zc_session=${token}`;
  }
  const call = (method: 'put' | 'delete', slug: string, cookie?: string) => {
    const req = request(app.getHttpServer())[method](`/me/list/${slug}`).set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req;
  };
  const list = (cookie: string) =>
    request(app.getHttpServer()).get('/me/list').set('Cookie', cookie);

  it('sem sessão → 401', async () => {
    expect((await request(app.getHttpServer()).get('/me/list')).status).toBe(401);
    expect((await call('put', 'sintel')).status).toBe(401);
    expect((await call('delete', 'sintel')).status).toBe(401);
  });

  it('PUT duas vezes → 204 e um item', async () => {
    const cookie = await userCookie('a@x.co');
    expect((await call('put', 'sintel', cookie)).status).toBe(204);
    expect((await call('put', 'sintel', cookie)).status).toBe(204);
    const got = await list(cookie);
    expect(got.body).toHaveLength(1);
    expect(got.body[0].filmSlug).toBe('sintel');
    expect(new Date(got.body[0].addedAt).toISOString()).toBe(got.body[0].addedAt);
  });

  it('DELETE remove o item e é idempotente', async () => {
    const cookie = await userCookie('a@x.co');
    await call('put', 'sintel', cookie);
    expect((await call('delete', 'sintel', cookie)).status).toBe(204);
    expect((await call('delete', 'sintel', cookie)).status).toBe(204);
    expect((await list(cookie)).body).toEqual([]);
  });

  it('PUT de filme inexistente ou não publicado → 404', async () => {
    const cookie = await userCookie('a@x.co');
    const res = await call('put', 'nao-existe', cookie);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found' });
    await db.update(films).set({ published: false });
    expect((await call('put', 'sintel', cookie)).status).toBe(404);
  });

  it('ordena por addedAt desc e isola usuários', async () => {
    const a = await userCookie('a@x.co');
    const b = await userCookie('b@x.co');
    const [first, second] = (await db.select({ slug: films.slug }).from(films)).map((f) => f.slug);
    await call('put', first!, a);
    await call('put', second!, a);
    await call('put', first!, b);
    const slugs = (await list(a)).body.map((i: { filmSlug: string }) => i.filmSlug);
    expect(slugs).toEqual([second, first]);
    expect((await list(b)).body).toHaveLength(1);
    expect(await db.select().from(watchlist)).toHaveLength(3);
  });
});
