import { listFilms } from '@zerocast/catalog';
import { films, users } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import { resetDb, TEST_DATABASE_URL } from '../../test/setup-db.js';
import { createDatabase, type DatabaseHandle } from './create-database.js';
import { seed } from './seed.js';

describe('seed', () => {
  let handle: DatabaseHandle;
  beforeAll(() => {
    handle = createDatabase({ databaseUrl: TEST_DATABASE_URL, nodeEnv: 'test' });
  });
  afterAll(async () => {
    await handle.pool.end();
  });
  beforeEach(() => resetDb(handle.db));

  it('é idempotente e nunca altera a senha de um admin existente', async () => {
    const { db } = handle;
    await seed(db, {
      adminEmail: '  Admin@Example.com ',
      adminInitialPassword: 'primeira-senha-1',
    });
    const [first] = await db.select().from(users);
    await seed(db, { adminEmail: 'admin@example.com', adminInitialPassword: 'segunda-senha-2' });

    expect(await db.select().from(films)).toHaveLength(listFilms().length);
    const all = await db.select().from(users);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ email: 'admin@example.com', role: 'admin' });
    expect(all[0]?.emailConfirmedAt).toBeInstanceOf(Date);
    expect(all[0]?.passwordHash).toBe(first?.passwordHash);
  });

  it('preserva os campos editoriais e restaura os técnicos', async () => {
    const { db } = handle;
    await seed(db, {});
    const [original] = await db.select().from(films).where(eq(films.slug, 'sintel'));
    await db
      .update(films)
      .set({
        title: 'Alterado',
        synopsis: 'Sinopse do admin',
        year: 1999,
        durationSeconds: 7,
        published: false,
        posterPath: 'outro/poster.jpg',
      })
      .where(eq(films.slug, 'sintel'));
    await seed(db, {});
    const [sintel] = await db.select().from(films).where(eq(films.slug, 'sintel'));
    expect(sintel).toMatchObject({
      title: 'Alterado',
      synopsis: 'Sinopse do admin',
      year: 1999,
      durationSeconds: 7,
      published: false,
      posterPath: original?.posterPath,
    });
  });

  it('um filme apagado volta inteiro e publicado no seed seguinte', async () => {
    const { db } = handle;
    await seed(db, {});
    const [original] = await db.select().from(films).where(eq(films.slug, 'sintel'));
    await db.delete(films).where(eq(films.slug, 'sintel'));
    await seed(db, {});
    const [sintel] = await db.select().from(films).where(eq(films.slug, 'sintel'));
    expect(sintel).toMatchObject({ title: original?.title, published: true });
  });

  it('não cria admin sem e-mail ou senha', async () => {
    const { db } = handle;
    await seed(db, { adminEmail: 'admin@example.com' });
    await seed(db, { adminInitialPassword: 'alguma-senha-12' });
    expect(await db.select().from(users)).toHaveLength(0);
  });
});
