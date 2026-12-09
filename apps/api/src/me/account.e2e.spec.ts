import type { INestApplication } from '@nestjs/common';
import type { Role } from '@zerocast/contracts';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { hashPassword } from '../auth/password.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import {
  emailTokens,
  sessions as sessionsTable,
  users,
  watchProgress,
  watchlist,
} from '../db/schema.js';
import { seed } from '../db/seed.js';
import { testEnv } from '../testing/test-env.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'senha-segura-123';

describe('DELETE /me', () => {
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

  async function userCookie(role: Role = 'user') {
    const [user] = await db
      .insert(users)
      .values({ email: `${role}@x.co`, passwordHash: await hashPassword(PASSWORD), role })
      .returning({ id: users.id });
    const { token } = await app.get(SessionsService, { strict: false }).create(user!.id);
    return { id: user!.id, cookie: `zc_session=${token}` };
  }
  const del = (body: unknown, cookie?: string) => {
    const req = request(app.getHttpServer()).delete('/me').set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body as object);
  };

  it('senha certa → 204; usuário, sessões, progresso e lista somem; cookies limpos', async () => {
    const { id, cookie } = await userCookie();
    await db
      .insert(watchProgress)
      .values({ userId: id, filmSlug: 'sintel', positionSeconds: 10, durationSeconds: 100 });
    await db.insert(watchlist).values({ userId: id, filmSlug: 'sintel' });
    await db
      .insert(emailTokens)
      .values({ userId: id, tokenHash: 'h', expiresAt: new Date(Date.now() + 60_000) });
    const res = await del({ password: PASSWORD }, cookie);
    expect(res.status).toBe(204);
    expect((res.headers['set-cookie'] as unknown as string[]).join('\n')).toMatch(
      /zc_session=;.*Expires=Thu, 01 Jan 1970/,
    );
    expect(await db.select().from(users)).toHaveLength(0);
    expect(await db.select().from(sessionsTable)).toHaveLength(0);
    expect(await db.select().from(watchProgress)).toHaveLength(0);
    expect(await db.select().from(watchlist)).toHaveLength(0);
    expect(await db.select().from(emailTokens)).toHaveLength(0);
  });

  it('senha errada → 401 invalid_credentials e a conta fica', async () => {
    const { cookie } = await userCookie();
    const res = await del({ password: 'errada' }, cookie);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'invalid_credentials' });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it('admin → 403 forbidden e a conta fica', async () => {
    const { cookie } = await userCookie('admin');
    const res = await del({ password: PASSWORD }, cookie);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      message: 'A conta de administrador não pode ser excluída.',
    });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it('sem sessão → 401; sem senha → 400', async () => {
    expect((await del({ password: PASSWORD })).status).toBe(401);
    const { cookie } = await userCookie();
    expect((await del({}, cookie)).status).toBe(400);
  });

  it('6ª tentativa com senha errada em 15 min → 429', async () => {
    const { cookie } = await userCookie();
    for (let i = 0; i < 5; i++)
      expect((await del({ password: 'errada' }, cookie)).status).toBe(401);
    expect((await del({ password: PASSWORD }, cookie)).status).toBe(429);
  });
});
