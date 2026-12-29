import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Film, SubtitleTrack, UpdateFilmRequest } from '@zerocast/contracts';
import { filmSubtitles, films } from '@zerocast/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';

type FilmRow = typeof films.$inferSelect;
type SubtitleRow = typeof filmSubtitles.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

function toSubtitle(row: SubtitleRow): SubtitleTrack {
  const track: SubtitleTrack = { lang: row.lang, label: row.label, path: row.path };
  if (row.isDefault) track.default = true;
  return track;
}

function toFilm(row: FilmRow, subtitles: SubtitleRow[]): Film {
  return {
    slug: row.slug,
    title: row.title,
    synopsis: row.synopsis,
    year: row.year,
    durationSeconds: row.durationSeconds,
    posterPath: row.posterPath,
    masterPath: row.masterPath,
    subtitles: subtitles.map(toSubtitle),
    license: {
      name: row.licenseName,
      url: row.licenseUrl,
      credit: row.licenseCredit,
    },
  };
}

/** Colunas de `films` derivadas de campos (opcionais) do contrato. */
function toColumns(film: UpdateFilmRequest): Partial<typeof films.$inferInsert> {
  return {
    ...(film.title !== undefined && { title: film.title }),
    ...(film.synopsis !== undefined && { synopsis: film.synopsis }),
    ...(film.year !== undefined && { year: film.year }),
    ...(film.durationSeconds !== undefined && { durationSeconds: film.durationSeconds }),
    ...(film.posterPath !== undefined && { posterPath: film.posterPath }),
    ...(film.masterPath !== undefined && { masterPath: film.masterPath }),
    ...(film.license !== undefined && {
      licenseName: film.license.name,
      licenseUrl: film.license.url,
      licenseCredit: film.license.credit,
    }),
  };
}

async function replaceSubtitles(tx: Tx, slug: string, subtitles: SubtitleTrack[]): Promise<void> {
  await tx.delete(filmSubtitles).where(eq(filmSubtitles.filmSlug, slug));
  if (subtitles.length === 0) return;
  await tx.insert(filmSubtitles).values(
    subtitles.map((s) => ({
      filmSlug: slug,
      lang: s.lang,
      label: s.label,
      path: s.path,
      isDefault: s.default ?? false,
    })),
  );
}

/** Violação de unicidade do Postgres (23505), direta ou embrulhada pelo drizzle em `cause`. */
function isUniqueViolation(error: unknown): boolean {
  const code = (e: unknown) => (e as { code?: unknown } | null)?.code;
  return code(error) === '23505' || code((error as { cause?: unknown } | null)?.cause) === '23505';
}

/**
 * Seed de um filme: o novo nasce inteiro e publicado; o existente só tem os campos técnicos
 * (pôster, master, licença, legendas) restaurados. Título, sinopse, ano, duração e `published`
 * são do admin e sobrevivem a todo deploy.
 */
export async function upsertFilm(tx: Tx, film: Film): Promise<void> {
  const technical = toColumns({
    posterPath: film.posterPath,
    masterPath: film.masterPath,
    license: film.license,
  });
  await tx
    .insert(films)
    .values({ slug: film.slug, ...toColumns(film), published: true } as typeof films.$inferInsert)
    .onConflictDoUpdate({ target: films.slug, set: { ...technical, updatedAt: new Date() } });
  await replaceSubtitles(tx, film.slug, film.subtitles);
}

@Injectable()
export class FilmsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Filmes publicados, por ano e título. */
  async list(): Promise<Film[]> {
    const rows = await this.db
      .select()
      .from(films)
      .where(eq(films.published, true))
      .orderBy(asc(films.year), asc(films.title));
    return this.withSubtitles(rows);
  }

  /** Qualquer estado (rotas administrativas). */
  async findBySlug(slug: string): Promise<Film | null> {
    const rows = await this.db.select().from(films).where(eq(films.slug, slug));
    return (await this.withSubtitles(rows))[0] ?? null;
  }

  /** Só filmes publicados (rotas públicas). */
  async findPublishedBySlug(slug: string): Promise<Film | null> {
    const rows = await this.db
      .select()
      .from(films)
      .where(and(eq(films.slug, slug), eq(films.published, true)));
    return (await this.withSubtitles(rows))[0] ?? null;
  }

  async exists(slug: string): Promise<boolean> {
    const rows = await this.db.select({ slug: films.slug }).from(films).where(eq(films.slug, slug));
    return rows.length > 0;
  }

  /** Existe e está publicado (progresso e lista aceitam só esses). */
  async existsPublished(slug: string): Promise<boolean> {
    const rows = await this.db
      .select({ slug: films.slug })
      .from(films)
      .where(and(eq(films.slug, slug), eq(films.published, true)));
    return rows.length > 0;
  }

  /** Cria o filme já publicado; slug repetido (inclusive em corrida) → 400 validation_failed. */
  async create(film: Film): Promise<Film> {
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(films).values({
          ...toColumns(film),
          slug: film.slug,
          published: true,
        } as typeof films.$inferInsert);
        await replaceSubtitles(tx, film.slug, film.subtitles);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BadRequestException({
          code: 'validation_failed',
          message: 'Já existe um filme com esse slug.',
        });
      }
      throw error;
    }
    return film;
  }

  /** Aplica o patch; `subtitles`, se presente, substitui todas as legendas. `null` se o slug não existe. */
  async update(slug: string, patch: UpdateFilmRequest): Promise<Film | null> {
    const found = await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(films)
        .set({ ...toColumns(patch), updatedAt: new Date() })
        .where(eq(films.slug, slug))
        .returning({ slug: films.slug });
      if (updated.length === 0) return false;
      if (patch.subtitles !== undefined) await replaceSubtitles(tx, slug, patch.subtitles);
      return true;
    });
    return found ? this.findBySlug(slug) : null;
  }

  private async withSubtitles(rows: FilmRow[]): Promise<Film[]> {
    if (rows.length === 0) return [];
    const subtitles = await this.db
      .select()
      .from(filmSubtitles)
      .where(
        inArray(
          filmSubtitles.filmSlug,
          rows.map((r) => r.slug),
        ),
      )
      .orderBy(desc(filmSubtitles.isDefault), asc(filmSubtitles.lang));
    return rows.map((row) =>
      toFilm(
        row,
        subtitles.filter((s) => s.filmSlug === row.slug),
      ),
    );
  }
}
