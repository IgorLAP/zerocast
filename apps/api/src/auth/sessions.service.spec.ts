import { eq } from 'drizzle-orm';
import { resetDb } from '../../test/setup-db.js';
import { createDatabase, type DatabaseHandle } from '../db/create-database.js';
import { sessions, users } from '../db/schema.js';
import { testEnv } from '../testing/test-env.js';
import { SessionsService } from './sessions.service.js';
import { hashToken } from './tokens.js';

const DAY = 24 * 60 * 60 * 1000;

describe('SessionsService', () => {
  let handle: DatabaseHandle;
  let service: SessionsService;
  let userId: string;

  beforeAll(() => {
    handle = createDatabase(testEnv());
  });
  afterAll(async () => {
    await handle.pool.end();
  });
  beforeEach(async () => {
    await resetDb(handle.db);
    service = new SessionsService(handle.db);
    const [user] = await handle.db
      .insert(users)
      .values({ email: 'a@b.co', passwordHash: 'x', emailConfirmedAt: new Date() })
      .returning({ id: users.id });
    userId = user!.id;
  });

  it('create + resolve devolve o usuário', async () => {
    const { token, expiresAt } = await service.create(userId);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(await service.resolve(token)).toEqual({
      user: { id: userId, email: 'a@b.co', role: 'user', emailConfirmed: true },
      expiresAt,
      renewed: false,
    });
  });

  it('o banco guarda só o hash do token', async () => {
    const { token } = await service.create(userId);
    const rows = await handle.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('token desconhecido → null', async () => {
    expect(await service.resolve('nao-existe')).toBeNull();
  });

  it('sessão expirada → null e é apagada', async () => {
    const { token } = await service.create(userId);
    await handle.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await service.resolve(token)).toBeNull();
    expect(await handle.db.select().from(sessions)).toHaveLength(0);
  });

  it('revoke invalida a sessão', async () => {
    const { token } = await service.create(userId);
    await service.revoke(token);
    expect(await service.resolve(token)).toBeNull();
  });

  it('revokeAllForUser apaga todas as sessões do usuário', async () => {
    const a = await service.create(userId);
    const b = await service.create(userId);
    await service.revokeAllForUser(userId);
    expect(await service.resolve(a.token)).toBeNull();
    expect(await service.resolve(b.token)).toBeNull();
  });

  it('last_seen_at com mais de 24 h estende expires_at e atualiza last_seen_at', async () => {
    const { token } = await service.create(userId);
    const old = new Date(Date.now() - 2 * DAY);
    await handle.db
      .update(sessions)
      .set({ lastSeenAt: old, expiresAt: new Date(Date.now() + 10 * DAY) });
    const resolved = await service.resolve(token);
    const [row] = await handle.db.select().from(sessions).where(eq(sessions.userId, userId));
    expect(resolved?.renewed).toBe(true);
    expect(resolved?.expiresAt).toEqual(row!.expiresAt);
    expect(row!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(row!.lastSeenAt.getTime()).toBeGreaterThan(old.getTime() + DAY);
  });

  it('last_seen_at recente não mexe na sessão', async () => {
    const { token } = await service.create(userId);
    const [before] = await handle.db.select().from(sessions);
    expect((await service.resolve(token))?.renewed).toBe(false);
    const [after] = await handle.db.select().from(sessions);
    expect(after).toEqual(before);
  });
});
