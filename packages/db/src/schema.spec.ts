import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { resetDb, TEST_DATABASE_URL } from '../test/setup-db.js';
import * as schema from './schema.js';

const { users, watchProgress, films, costLock } = schema;

describe('schema', () => {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 2 });
  const db = drizzle(pool, { schema });

  beforeEach(async () => {
    await resetDb(db);
    await db.insert(films).values({
      slug: 'sintel',
      title: 'Sintel',
      synopsis: 's',
      year: 2010,
      durationSeconds: 888,
      posterPath: 'p',
      masterPath: 'm',
      licenseName: 'CC BY 3.0',
      licenseUrl: 'https://example.com',
      licenseCredit: 'c',
    });
  });
  afterAll(() => pool.end());

  const newUser = (email = 'a@b.c') =>
    db.insert(users).values({ email, passwordHash: 'h' }).returning();

  it('apaga o progresso quando o usuário é apagado (cascade)', async () => {
    const [user] = await newUser();
    await db.insert(watchProgress).values({
      userId: user!.id,
      filmSlug: 'sintel',
      positionSeconds: 10,
      durationSeconds: 888,
    });
    await db.delete(users).where(eq(users.id, user!.id));
    expect(await db.select().from(watchProgress)).toHaveLength(0);
  });

  it('rejeita e-mail duplicado', async () => {
    await newUser();
    await expect(newUser()).rejects.toMatchObject({
      cause: { code: '23505' },
    });
  });

  it('atualiza o progresso duplicado com onConflictDoUpdate', async () => {
    const [user] = await newUser();
    const row = { userId: user!.id, filmSlug: 'sintel', durationSeconds: 888 };
    for (const positionSeconds of [10, 99]) {
      await db
        .insert(watchProgress)
        .values({ ...row, positionSeconds })
        .onConflictDoUpdate({
          target: [watchProgress.userId, watchProgress.filmSlug],
          set: { positionSeconds },
        });
    }
    const rows = await db.select().from(watchProgress);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.positionSeconds).toBe(99);
  });

  it('usa role user por padrão', async () => {
    const [user] = await newUser();
    expect(user!.role).toBe('user');
  });

  it('a migração cria a linha única da trava de custo, destravada', async () => {
    expect(await db.select().from(costLock)).toEqual([
      expect.objectContaining({ id: 1, locked: false, consecutiveFailures: 0 }),
    ]);
  });

  it('rejeita uma segunda linha na trava de custo', async () => {
    await expect(db.insert(costLock).values({ id: 2 })).rejects.toMatchObject({
      cause: { code: '23514' },
    });
  });
});
