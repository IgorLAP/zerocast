import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Me } from '@zerocast/contracts';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../db/db.module.js';
import { emailTokens, users } from '../db/schema.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { hashPassword, verifyPassword } from './password.js';
import { RateLimitService } from './rate-limit.service.js';
import { SessionsService, type SessionUser } from './sessions.service.js';
import { generateToken, hashToken } from './tokens.js';

const HOUR = 3600;
const QUARTER_HOUR = 900;
const CONFIRM_TTL_MS = 24 * HOUR * 1000;

export interface AuthResult {
  me: Me;
  session: { token: string; expiresAt: Date };
}

export const toMe = (user: SessionUser): Me => ({
  id: user.id,
  email: user.email,
  role: user.role,
  emailConfirmed: user.emailConfirmed,
});

const invalidCredentials = () =>
  new UnauthorizedException({
    code: 'invalid_credentials',
    message: 'E-mail ou senha incorretos.',
  });

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Hash descartável: login de e-mail inexistente gasta o mesmo tempo de um existente. */
  private dummyHash?: Promise<string>;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(MAILER) private readonly mailer: Mailer,
    private readonly sessions: SessionsService,
    private readonly rateLimit: RateLimitService,
  ) {}

  /** Resposta idêntica exista o e-mail ou não; só envia e-mail para contas novas. */
  async register(email: string, password: string, ip: string): Promise<void> {
    await this.rateLimit.hit(`register:ip:${ip}`, 5, HOUR);
    // Hash sempre, para que conta nova e existente levem tempo parecido.
    const passwordHash = await hashPassword(password);
    const created = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, passwordHash })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      if (!user) return null;
      return this.insertConfirmationToken(tx, user.id);
    });
    if (!created) return;
    try {
      await this.mailer.sendConfirmation(email, this.confirmUrl(created));
    } catch (error) {
      // A pessoa pode pedir o reenvio; o cadastro não falha por isso.
      this.logger.error(
        `Falha ao enviar o e-mail de confirmação: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async confirm(token: string): Promise<AuthResult> {
    const userId = await this.db.transaction(async (tx) => {
      const [used] = await tx
        .update(emailTokens)
        .set({ usedAt: sql`now()` })
        .where(
          and(
            eq(emailTokens.tokenHash, hashToken(token)),
            eq(emailTokens.purpose, 'confirm_email'),
            isNull(emailTokens.usedAt),
            gt(emailTokens.expiresAt, sql`now()`),
          ),
        )
        .returning({ userId: emailTokens.userId });
      if (!used) return null;
      await tx
        .update(users)
        .set({ emailConfirmedAt: sql`coalesce(${users.emailConfirmedAt}, now())` })
        .where(eq(users.id, used.userId));
      return used.userId;
    });
    if (!userId) {
      throw new BadRequestException({
        code: 'invalid_token',
        message: 'Este link de confirmação é inválido ou expirou.',
      });
    }
    return this.startSession(userId);
  }

  async resendConfirmation(user: SessionUser): Promise<void> {
    if (user.emailConfirmed) return;
    await this.rateLimit.hit(`resend:user:${user.id}`, 3, HOUR);
    const token = await this.db.transaction(async (tx) => {
      // O link anterior deixa de valer: só o mais recente confirma.
      await tx
        .delete(emailTokens)
        .where(
          and(
            eq(emailTokens.userId, user.id),
            eq(emailTokens.purpose, 'confirm_email'),
            isNull(emailTokens.usedAt),
          ),
        );
      return this.insertConfirmationToken(tx, user.id);
    });
    await this.mailer.sendConfirmation(user.email, this.confirmUrl(token));
  }

  async login(email: string, password: string, ip: string): Promise<AuthResult> {
    await this.rateLimit.hit(`login:ip:${ip}`, 10, QUARTER_HOUR);
    await this.rateLimit.hit(`login:email:${email}`, 5, QUARTER_HOUR);
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const valid = await verifyPassword(password, hash);
    if (!user || !valid) throw invalidCredentials();
    return {
      me: toMe({
        id: user.id,
        email: user.email,
        role: user.role,
        emailConfirmed: user.emailConfirmedAt !== null,
      }),
      session: await this.sessions.create(user.id),
    };
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.revoke(token);
  }

  async deleteAccount(user: SessionUser, password: string): Promise<void> {
    if (user.role === 'admin') {
      throw new ForbiddenException({
        code: 'forbidden',
        message: 'A conta de administrador não pode ser excluída.',
      });
    }
    // Quem tem só o cookie não pode adivinhar a senha sem limite.
    await this.rateLimit.hit(`delete-account:user:${user.id}`, 5, QUARTER_HOUR);
    const [row] = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id));
    if (!row || !(await verifyPassword(password, row.passwordHash))) throw invalidCredentials();
    await this.db.delete(users).where(eq(users.id, user.id));
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword('senha-descartavel-para-igualar-o-tempo');
    return this.dummyHash;
  }

  private async startSession(userId: string): Promise<AuthResult> {
    const [row] = await this.db.select().from(users).where(eq(users.id, userId));
    const session = await this.sessions.create(userId);
    return {
      me: toMe({
        id: row!.id,
        email: row!.email,
        role: row!.role,
        emailConfirmed: row!.emailConfirmedAt !== null,
      }),
      session,
    };
  }

  private async insertConfirmationToken(
    db: Pick<Database, 'insert'>,
    userId: string,
  ): Promise<string> {
    const { token, hash } = generateToken();
    await db.insert(emailTokens).values({
      userId,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + CONFIRM_TTL_MS),
    });
    return token;
  }

  private confirmUrl(token: string): string {
    return `${this.env.appBaseUrl.replace(/\/+$/, '')}/confirmar?token=${token}`;
  }
}
