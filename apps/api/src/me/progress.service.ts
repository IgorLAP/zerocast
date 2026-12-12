import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { SaveProgressRequest, WatchProgress } from '@zerocast/contracts';
import { desc, eq } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { watchProgress } from '../db/schema.js';
import { FilmsRepository } from '../films/films.repository.js';
import { filmNotFound } from './film-not-found.js';

/** Tolerância (s) para a posição passar um pouco da duração declarada. */
const POSITION_SLACK_SECONDS = 5;

@Injectable()
export class ProgressService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly films: FilmsRepository,
  ) {}

  async list(userId: string): Promise<WatchProgress[]> {
    const rows = await this.db
      .select()
      .from(watchProgress)
      .where(eq(watchProgress.userId, userId))
      .orderBy(desc(watchProgress.updatedAt));
    return rows.map((r) => ({
      filmSlug: r.filmSlug,
      positionSeconds: r.positionSeconds,
      durationSeconds: r.durationSeconds,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async save(userId: string, slug: string, body: SaveProgressRequest): Promise<void> {
    const positionSeconds = Math.floor(body.positionSeconds);
    const durationSeconds = Math.floor(body.durationSeconds);
    if (durationSeconds < 1 || positionSeconds > durationSeconds + POSITION_SLACK_SECONDS) {
      throw new BadRequestException({
        code: 'validation_failed',
        message: 'Posição de reprodução inválida.',
      });
    }
    if (!(await this.films.existsPublished(slug))) throw filmNotFound();
    await this.db
      .insert(watchProgress)
      .values({ userId, filmSlug: slug, positionSeconds, durationSeconds })
      .onConflictDoUpdate({
        target: [watchProgress.userId, watchProgress.filmSlug],
        set: { positionSeconds, durationSeconds, updatedAt: new Date() },
      });
  }
}
