import { listFilms } from '@zerocast/catalog';
import { users } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../auth/password.js';
import { upsertFilm } from '../films/films.repository.js';
import { createDatabase, type Database } from './create-database.js';

export interface SeedOptions {
  adminEmail?: string;
  adminInitialPassword?: string;
}

/** Upsert dos filmes do catálogo; cria o admin só se ainda não existir (nunca troca senha). */
export async function seed(db: Database, opts: SeedOptions): Promise<void> {
  await db.transaction(async (tx) => {
    for (const film of listFilms()) await upsertFilm(tx, film);
  });

  const email = opts.adminEmail?.trim().toLowerCase();
  if (!email || !opts.adminInitialPassword) {
    return;
  }
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing.length > 0) return;
  await db.insert(users).values({
    email,
    passwordHash: await hashPassword(opts.adminInitialPassword),
    role: 'admin',
    emailConfirmedAt: new Date(),
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL não definida.');
    process.exit(1);
  }
  const { db, pool } = createDatabase({ databaseUrl: url, nodeEnv: 'development' });
  const adminEmail = process.env['ADMIN_EMAIL'];
  const adminInitialPassword = process.env['ADMIN_INITIAL_PASSWORD'];
  if (!adminEmail || !adminInitialPassword) {
    console.log('ADMIN_EMAIL/ADMIN_INITIAL_PASSWORD não definidos: admin não criado.');
  }
  seed(db, { adminEmail, adminInitialPassword })
    .then(
      () => console.log('Seed concluído.'),
      (error: unknown) => {
        console.error(error);
        process.exitCode = 1;
      },
    )
    .finally(() => pool.end());
}
