import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { hashPassword } from '../auth/password.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { films, users, watchProgress } from '../db/schema.js';
import { seed } from '../db/seed.js';
import { testEnv } from '../testing/test-env.js';

const ORIGIN = 'http://localhost:3000';

describe('progresso de reprodução', () => {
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
  const put = (slug: string, body: object, cookie?: string) => {
    const req = request(app.getHttpServer()).put(`/me/progress/${slug}`).set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body);
  };
  const list = (cookie: string) =>
    request(app.getHttpServer()).get('/me/progress').set('Cookie', cookie);

  it('sem sessão → 401', async () => {
    expect((await request(app.getHttpServer()).get('/me/progress')).status).toBe(401);
    expect((await put('sintel', { positionSeconds: 1, durationSeconds: 10 })).status).toBe(401);
  });

  it('PUT → 204 e GET devolve o item', async () => {
    const cookie = await userCookie('a@x.co');
    const res = await put('sintel', { positionSeconds: 120, durationSeconds: 635 }, cookie);
    expect(res.status).toBe(204);
    const got = await list(cookie);
    expect(got.status).toBe(200);
    expect(got.body).toHaveLength(1);
    expect(got.body[0]).toMatchObject({
      filmSlug: 'sintel',
      positionSeconds: 120,
      durationSeconds: 635,
    });
    expect(new Date(got.body[0].updatedAt).toISOString()).toBe(got.body[0].updatedAt);
  });

  it('novo PUT atualiza a mesma linha; decimais são truncados', async () => {
    const cookie = await userCookie('a@x.co');
    await put('sintel', { positionSeconds: 10, durationSeconds: 635 }, cookie);
    await put('sintel', { positionSeconds: 200.9, durationSeconds: 635.4 }, cookie);
    const got = await list(cookie);
    expect(got.body).toHaveLength(1);
    expect(got.body[0]).toMatchObject({ positionSeconds: 200, durationSeconds: 635 });
  });

  it('dois PUT concorrentes → ambos 204 e uma linha', async () => {
    const cookie = await userCookie('a@x.co');
    const results = await Promise.all([
      put('sintel', { positionSeconds: 10, durationSeconds: 635 }, cookie),
      put('sintel', { positionSeconds: 20, durationSeconds: 635 }, cookie),
    ]);
    expect(results.map((r) => r.status)).toEqual([204, 204]);
    expect(await db.select().from(watchProgress)).toHaveLength(1);
  });

  it.each([
    [{ positionSeconds: -1, durationSeconds: 635 }],
    [{ positionSeconds: 10, durationSeconds: 0 }],
    [{ positionSeconds: 0, durationSeconds: 0.5 }],
    [{ positionSeconds: 641, durationSeconds: 635 }],
    [{ positionSeconds: '10', durationSeconds: 635 }],
    [{ positionSeconds: 10 }],
  ])('corpo inválido %j → 400', async (body) => {
    const cookie = await userCookie('a@x.co');
    expect((await put('sintel', body, cookie)).status).toBe(400);
  });

  it('posição até duração + 5 é aceita', async () => {
    const cookie = await userCookie('a@x.co');
    const res = await put('sintel', { positionSeconds: 640, durationSeconds: 635 }, cookie);
    expect(res.status).toBe(204);
  });

  it('slug inexistente → 404', async () => {
    const cookie = await userCookie('a@x.co');
    const res = await put('nao-existe', { positionSeconds: 1, durationSeconds: 10 }, cookie);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found', message: 'Filme não encontrado.' });
  });

  it('filme não publicado → 404', async () => {
    const cookie = await userCookie('a@x.co');
    await db.update(films).set({ published: false });
    const res = await put('sintel', { positionSeconds: 1, durationSeconds: 10 }, cookie);
    expect(res.status).toBe(404);
  });

  it('mais recente primeiro; usuário A não vê o progresso de B', async () => {
    const a = await userCookie('a@x.co');
    const b = await userCookie('b@x.co');
    const [first, second] = (await db.select({ slug: films.slug }).from(films)).map((f) => f.slug);
    await put(first!, { positionSeconds: 1, durationSeconds: 10 }, a);
    await put(second!, { positionSeconds: 2, durationSeconds: 10 }, a);
    await put(first!, { positionSeconds: 9, durationSeconds: 10 }, b);
    const gotA = await list(a);
    expect(gotA.body.map((p: { filmSlug: string }) => p.filmSlug)).toEqual([second, first]);
    expect(gotA.body[1].positionSeconds).toBe(1);
    expect((await list(b)).body).toHaveLength(1);
  });
});
