import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { rateLimits } from '../db/schema.js';

@Injectable()
export class RateLimitService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Conta uma tentativa na janela atual; passou de `limit` → 429. */
  async hit(key: string, limit: number, windowSeconds: number): Promise<void> {
    const windowMs = windowSeconds * 1000;
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    const [row] = await this.db
      .insert(rateLimits)
      .values({ key, windowStart, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimits.key, rateLimits.windowStart],
        set: { count: sql`${rateLimits.count} + 1` },
      })
      .returning({ count: rateLimits.count });
    if (row && row.count > limit) {
      throw new HttpException(
        { code: 'rate_limited', message: 'Muitas tentativas. Aguarde alguns minutos.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
