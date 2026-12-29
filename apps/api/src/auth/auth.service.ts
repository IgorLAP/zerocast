import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import type { Me } from '@zerocast/contracts';
import { emailTokens, sessions, users } from '@zerocast/db';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../db/db.module.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { hashPassword, verifyPassword } from './password.js';
import { RateLimitService } from './rate-limit.service.js';
import { SessionsService, type SessionUser } from './sessions.service.js';
import { generateToken, hashToken } from './tokens.js';

const HOUR = 3600;
const QUARTER_HOUR = 900;
const CONFIRM_TTL_MS = 24 * HOUR * 1000;
const RESET_TTL_MS = HOUR * 1000;

/** Piso de duração de toda resposta de cadastro (ver `register`). */
export const REGISTER_MIN_RESPONSE_MS = 1000;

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
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  /** Hash descartável: login de e-mail inexistente gasta o mesmo tempo de um existente. */
  private dummyHash = '';
  /** Sobrescrevível nos testes para não dormir de verdade. */
  registerMinResponseMs = REGISTER_MIN_RESPONSE_MS;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(MAILER) private readonly mailer: Mailer,
    private readonly sessions: SessionsService,
    private readonly rateLimit: RateLimitService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await hashPassword('senha-descartavel-para-igualar-o-tempo');
  }

  /**
   * Resposta idêntica exista o e-mail ou não. Conta nova recebe a confirmação; e-mail que já tem
   * conta recebe um aviso (no máximo 1 por hora), que pode ser pulado pelo limite. Por isso toda
   * resposta é segurada até `registerMinResponseMs`, para que o tempo não revele se o e-mail já
   * tem cadastro.
   */
  async register(email: string, password: string, ip: string): Promise<void> {
    await this.rateLimit.hit(`register:ip:${ip}`, 5, HOUR);
    const startedAt = Date.now();
    await this.registerAccount(email, password);
    await this.holdUntilFloor(startedAt);
  }

  /** Segura a resposta até `registerMinResponseMs` desde `startedAt`. */
  private async holdUntilFloor(startedAt: number): Promise<void> {
    const remaining = this.registerMinResponseMs - (Date.now() - startedAt);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  }

  /**
   * Resposta idêntica exista a conta ou não: o limite por e-mail (1 por hora) só deixa de enviar,
   * nunca vira 429, e o piso de tempo esconde se houve envio.
   */
  async forgotPassword(email: string, ip: string): Promise<void> {
    await this.rateLimit.hit(`forgot:ip:${ip}`, 5, HOUR);
    const startedAt = Date.now();
    const [user] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (user && (await this.rateLimit.tryHit(`forgot:email:${email}`, 1, HOUR))) {
      const token = await this.insertToken(this.db, user.id, 'reset_password', RESET_TTL_MS);
      try {
        await this.mailer.sendPasswordReset(email, this.resetUrl(token));
      } catch (error) {
        this.logger.error(
          `Falha ao enviar o e-mail de redefinição de senha: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    await this.holdUntilFloor(startedAt);
  }

  async resetPassword(token: string, password: string, ip: string): Promise<AuthResult> {
    await this.rateLimit.hit(`reset:ip:${ip}`, 10, QUARTER_HOUR);
    const passwordHash = await hashPassword(password);
    const userId = await this.db.transaction(async (tx) => {
      const [used] = await tx
        .update(emailTokens)
        .set({ usedAt: sql`now()` })
        .where(
          and(
            eq(emailTokens.tokenHash, hashToken(token)),
            eq(emailTokens.purpose, 'reset_password'),
            isNull(emailTokens.usedAt),
            gt(emailTokens.expiresAt, sql`now()`),
          ),
        )
        .returning({ userId: emailTokens.userId });
      if (!used) return null;
      await tx
        .update(users)
        .set({ passwordHash, emailConfirmedAt: sql`coalesce(${users.emailConfirmedAt}, now())` })
        .where(eq(users.id, used.userId));
      await tx.delete(sessions).where(eq(sessions.userId, used.userId));
      await tx
        .delete(emailTokens)
        .where(
          and(
            eq(emailTokens.userId, used.userId),
            eq(emailTokens.purpose, 'reset_password'),
            isNull(emailTokens.usedAt),
          ),
        );
      return used.userId;
    });
    if (!userId) {
      throw new BadRequestException({
        code: 'invalid_token',
        message: 'Este link de redefinição é inválido ou expirou.',
      });
    }
    return this.startSession(userId);
  }

  private async registerAccount(email: string, password: string): Promise<void> {
    // Hash sempre, para que conta nova e existente levem tempo parecido.
    const passwordHash = await hashPassword(password);
    const created = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, passwordHash })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      if (!user) return null;
      return this.insertToken(tx, user.id, 'confirm_email', CONFIRM_TTL_MS);
    });
    if (!created) {
      // A senha digitada agora é descartada: a conta fica com a do primeiro cadastro.
      await this.tryNotifyAccountExists(email);
      return;
    }
    // A pessoa pode pedir o reenvio; o cadastro não falha por isso.
    await this.trySendConfirmation(email, created);
  }

  /**
   * Avisa o dono do endereço que alguém tentou cadastrá-lo de novo. O limite por e-mail (1 por
   * hora) não pode virar 429, senão revelaria a conta; acima dele o aviso só não sai.
   */
  private async tryNotifyAccountExists(to: string): Promise<void> {
    if (!(await this.rateLimit.tryHit(`register-exists:email:${to}`, 1, HOUR))) return;
    try {
      await this.mailer.sendAccountExists(to, this.loginUrl(), this.forgotPasswordUrl());
    } catch (error) {
      this.logger.error(
        `Falha ao enviar o aviso de cadastro repetido: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async trySendConfirmation(to: string, token: string): Promise<boolean> {
    try {
      await this.mailer.sendConfirmation(to, this.confirmUrl(token));
      return true;
    } catch (error) {
      this.logger.error(
        `Falha ao enviar o e-mail de confirmação: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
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
    const token = await this.insertToken(this.db, user.id, 'confirm_email', CONFIRM_TTL_MS);
    // Só depois do envio os links anteriores deixam de valer; se falhar, o antigo continua.
    if (!(await this.trySendConfirmation(user.email, token))) {
      await this.db.delete(emailTokens).where(eq(emailTokens.tokenHash, hashToken(token)));
      throw new BadGatewayException({
        code: 'email_send_failed',
        message: 'Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.',
      });
    }
    await this.db
      .delete(emailTokens)
      .where(
        and(
          eq(emailTokens.userId, user.id),
          eq(emailTokens.purpose, 'confirm_email'),
          isNull(emailTokens.usedAt),
          ne(emailTokens.tokenHash, hashToken(token)),
        ),
      );
  }

  async login(email: string, password: string, ip: string): Promise<AuthResult> {
    await this.rateLimit.hit(`login:ip:${ip}`, 10, QUARTER_HOUR);
    await this.rateLimit.hit(`login:email:${email}`, 5, QUARTER_HOUR);
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    const hash = user?.passwordHash ?? this.dummyHash;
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

  /**
   * Liga (`on`) ou desliga o modo demonstração. O `UPDATE` filtra pelo papel de origem, então um
   * `admin` nunca é tocado, nem em corrida; os outros papéis ficam como estão. Devolve o `Me` com o
   * papel lido do banco depois da troca.
   */
  async setDemoAdmin(user: SessionUser, on: boolean): Promise<Me> {
    if (on && user.role === 'user' && !user.emailConfirmed) {
      throw new ForbiddenException({
        code: 'email_not_confirmed',
        message: 'Confirme seu e-mail para ver o painel admin.',
      });
    }
    const [from, to] = on ? (['user', 'demo_admin'] as const) : (['demo_admin', 'user'] as const);
    await this.db
      .update(users)
      .set({ role: to })
      .where(and(eq(users.id, user.id), eq(users.role, from)));
    const [row] = await this.db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, user.id));
    return toMe({ ...user, role: row?.role ?? user.role });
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

  private async insertToken(
    db: Pick<Database, 'insert'>,
    userId: string,
    purpose: 'confirm_email' | 'reset_password',
    ttlMs: number,
  ): Promise<string> {
    const { token, hash } = generateToken();
    await db.insert(emailTokens).values({
      userId,
      tokenHash: hash,
      purpose,
      expiresAt: new Date(Date.now() + ttlMs),
    });
    return token;
  }

  private baseUrl(): string {
    return this.env.appBaseUrl.replace(/\/+$/, '');
  }

  private loginUrl(): string {
    return `${this.baseUrl()}/entrar`;
  }

  private forgotPasswordUrl(): string {
    return `${this.baseUrl()}/esqueci-senha`;
  }

  private confirmUrl(token: string): string {
    return `${this.baseUrl()}/confirmar?token=${token}`;
  }

  private resetUrl(token: string): string {
    return `${this.baseUrl()}/redefinir-senha?token=${token}`;
  }
}
