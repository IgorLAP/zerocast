import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { lt, sql } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { rateLimits } from '../db/schema.js';
import { hashToken } from './tokens.js';

/** Maior janela em uso (1 h): linhas com `window_start` mais antigas já venceram. */
const MAX_WINDOW_MS = 3_600_000;

@Injectable()
export class RateLimitService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Conta uma tentativa na janela atual; passou de `limit` → 429.
   * A chave (que pode conter e-mail ou IP) vai ao banco só como SHA-256, e as janelas
   * vencidas são apagadas a cada chamada (tabela minúscula: o DELETE é barato).
   */
  async hit(rawKey: string, limit: number, windowSeconds: number): Promise<void> {
    if (!(await this.tryHit(rawKey, limit, windowSeconds))) {
      throw new HttpException(
        { code: 'rate_limited', message: 'Muitas tentativas. Aguarde alguns minutos.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Como `hit`, mas devolve `false` acima do limite em vez de lançar. Para limites que não
   * podem aparecer na resposta (ex.: o aviso de cadastro repetido, que revelaria a conta).
   */
  async tryHit(rawKey: string, limit: number, windowSeconds: number): Promise<boolean> {
    const key = hashToken(rawKey);
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const windowStart = new Date(Math.floor(now / windowMs) * windowMs);
    await this.db
      .delete(rateLimits)
      .where(lt(rateLimits.windowStart, new Date(now - MAX_WINDOW_MS)));
    const [row] = await this.db
      .insert(rateLimits)
      .values({ key, windowStart, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimits.key, rateLimits.windowStart],
        set: { count: sql`${rateLimits.count} + 1` },
      })
      .returning({ count: rateLimits.count });
    return row!.count <= limit;
  }
}
