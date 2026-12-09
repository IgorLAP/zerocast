import { Inject, Injectable } from '@nestjs/common';
import type { Role } from '@zerocast/contracts';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { sessions, users } from '../db/schema.js';
import { generateToken, hashToken } from './tokens.js';

export interface SessionUser {
  id: string;
  email: string;
  role: Role;
  emailConfirmed: boolean;
}

export interface ResolvedSession {
  user: SessionUser;
  expiresAt: Date;
  /** `true` quando a validade foi estendida agora (o cookie deve ser reenviado). */
  renewed: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * DAY_MS;

@Injectable()
export class SessionsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(userId: string): Promise<{ token: string; expiresAt: Date }> {
    const { token, hash } = generateToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.db.insert(sessions).values({ userId, tokenHash: hash, expiresAt });
    return { token, expiresAt };
  }

  /** Usuário da sessão; renova a validade (deslizante) se vista há mais de 24 h. Expirada → apaga e `null`. */
  async resolve(token: string): Promise<ResolvedSession | null> {
    const [row] = await this.db
      .select({
        sessionId: sessions.id,
        expiresAt: sessions.expiresAt,
        lastSeenAt: sessions.lastSeenAt,
        id: users.id,
        email: users.email,
        role: users.role,
        emailConfirmedAt: users.emailConfirmedAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, hashToken(token)));
    if (!row) return null;

    const now = Date.now();
    if (row.expiresAt.getTime() <= now) {
      await this.db.delete(sessions).where(eq(sessions.id, row.sessionId));
      return null;
    }
    const user: SessionUser = {
      id: row.id,
      email: row.email,
      role: row.role,
      emailConfirmed: row.emailConfirmedAt !== null,
    };
    if (now - row.lastSeenAt.getTime() <= DAY_MS) {
      return { user, expiresAt: row.expiresAt, renewed: false };
    }
    const expiresAt = new Date(now + SESSION_TTL_MS);
    await this.db
      .update(sessions)
      .set({ lastSeenAt: new Date(now), expiresAt })
      .where(eq(sessions.id, row.sessionId));
    return { user, expiresAt, renewed: true };
  }

  async revoke(token: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }
}
