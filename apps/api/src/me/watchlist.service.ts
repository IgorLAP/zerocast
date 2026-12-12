import { Inject, Injectable } from '@nestjs/common';
import type { WatchlistItem } from '@zerocast/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { watchlist } from '../db/schema.js';
import { FilmsRepository } from '../films/films.repository.js';
import { filmNotFound } from './film-not-found.js';

@Injectable()
export class WatchlistService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly films: FilmsRepository,
  ) {}

  async list(userId: string): Promise<WatchlistItem[]> {
    const rows = await this.db
      .select()
      .from(watchlist)
      .where(eq(watchlist.userId, userId))
      .orderBy(desc(watchlist.addedAt));
    return rows.map((r) => ({ filmSlug: r.filmSlug, addedAt: r.addedAt.toISOString() }));
  }

  async add(userId: string, slug: string): Promise<void> {
    if (!(await this.films.existsPublished(slug))) throw filmNotFound();
    await this.db.insert(watchlist).values({ userId, filmSlug: slug }).onConflictDoNothing();
  }

  async remove(userId: string, slug: string): Promise<void> {
    await this.db
      .delete(watchlist)
      .where(and(eq(watchlist.userId, userId), eq(watchlist.filmSlug, slug)));
  }
}
