import type { INestApplication } from '@nestjs/common';
import type { Me } from '@zerocast/contracts';
import { emailTokens, users } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { Logger } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { testEnv } from '../testing/test-env.js';
import { generateToken } from './tokens.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'senha-segura-123';

describe('auth', () => {
  let app: INestApplication;
  let db: Database;
  let outbox: string;

  beforeEach(async () => {
    outbox = join(mkdtempSync(join(tmpdir(), 'zc-outbox-')), 'outbox.jsonl');
    app = await createApp(testEnv({ mailer: 'file', mailOutboxFile: outbox }));
    db = app.get<Database>(DB);
    await resetDb(db);
    app.get(AuthService, { strict: false }).registerMinResponseMs = 0;
  });
  afterEach(async () => {
    await app.close();
  });

  type OutboxLine = {
    to: string;
    kind: string;
    confirmUrl: string;
    loginUrl: string;
    forgotPasswordUrl: string;
    resetUrl: string;
  };
  const outboxLines = (): OutboxLine[] => {
    try {
      return readFileSync(outbox, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as OutboxLine);
    } catch {
      return [];
    }
  };
  /** E-mails de confirmação. */
  const emails = () => outboxLines().filter((m) => m.kind === 'confirmation');
  /** Avisos de cadastro com e-mail que já tem conta. */
  const notices = () => outboxLines().filter((m) => m.kind === 'account_exists');
  /** E-mails de redefinição de senha. */
  const resets = () => outboxLines().filter((m) => m.kind === 'password_reset');
  const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

  const post = (path: string, body: unknown, cookie?: string) => {
    const req = request(app.getHttpServer()).post(path).set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body as object);
  };
  const register = (email = 'foo@example.com', extra: object = {}) =>
    post('/auth/register', { email, password: PASSWORD, acceptedPrivacy: true, ...extra });
  const forgot = (email = 'foo@example.com') => post('/auth/forgot-password', { email });
  const reset = (token: string, password = 'senha-nova-456') =>
    post('/auth/reset-password', { token, password });
  const sessionCookie = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])
      .map((c) => c.split(';')[0]!)
      .filter((c) => c.startsWith('zc_session=') && c !== 'zc_session=')
      .join('');

  async function confirmed(email = 'foo@example.com') {
    await register(email);
    const sent = emails().at(-1)!;
    return post('/auth/confirm', { token: tokenOf(sent.confirmUrl) });
  }

  describe('POST /auth/register', () => {
    it('normaliza o e-mail, responde 202 {} e envia a confirmação', async () => {
      const res = await register(' Foo@Example.com ');
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      const sent = emails();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.to).toBe('foo@example.com');
      expect(sent[0]!.confirmUrl.startsWith(`${ORIGIN}/confirmar?token=`)).toBe(true);
      const [user] = await db.select().from(users);
      expect(user!.email).toBe('foo@example.com');
      expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user!.emailConfirmedAt).toBeNull();
    });

    it('e-mail repetido → 202 idêntico, sem nova confirmação e sem trocar a senha', async () => {
      const first = await register();
      const [before] = await db.select().from(users);
      const again = await register('FOO@example.com', { password: 'outra-senha-qualquer' });
      expect(again.status).toBe(first.status);
      expect(again.body).toEqual(first.body);
      expect(emails()).toHaveLength(1);
      const all = await db.select().from(users);
      expect(all).toHaveLength(1);
      expect(all[0]!.passwordHash).toBe(before!.passwordHash);
    });

    it('e-mail repetido → aviso ao dono do endereço com o link de entrada, 1 por hora', async () => {
      await register();
      expect(notices()).toHaveLength(0);
      await register();
      expect(notices()).toEqual([
        expect.objectContaining({
          to: 'foo@example.com',
          loginUrl: `${ORIGIN}/entrar`,
          forgotPasswordUrl: `${ORIGIN}/esqueci-senha`,
        }),
      ]);
      await register();
      expect(notices()).toHaveLength(1);
    });

    it('falha no envio do aviso não muda a resposta', async () => {
      await register();
      const mailer = app.get<Mailer>(MAILER, { strict: false });
      vi.spyOn(mailer, 'sendAccountExists').mockRejectedValueOnce(
        new Error('Resend respondeu 500'),
      );
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const res = await register();
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('Resend respondeu 500'));
    });

    it('validação: sem acceptedPrivacy, false, senha curta/longa, e-mail inválido → 400', async () => {
      const base = { email: 'a@b.co', password: PASSWORD, acceptedPrivacy: true };
      const semAceite = { email: base.email, password: base.password };
      for (const body of [
        semAceite,
        { ...base, acceptedPrivacy: false },
        { ...base, password: '123456789' },
        { ...base, password: 'x'.repeat(129) },
        { ...base, email: 'não-é-email' },
        { ...base, extra: 1 },
      ]) {
        const res = await post('/auth/register', body);
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'validation_failed' });
      }
      expect(emails()).toHaveLength(0);
    });

    it('senha de 10 e de 128 caracteres são aceitas', async () => {
      expect((await register('a@b.co', { password: 'x'.repeat(10) })).status).toBe(202);
      expect((await register('c@d.co', { password: 'x'.repeat(128) })).status).toBe(202);
    });

    it('toda resposta de cadastro espera o piso, com e-mail novo ou já existente', async () => {
      const floor = 300;
      app.get(AuthService, { strict: false }).registerMinResponseMs = floor;
      for (const email of ['novo@x.co', 'novo@x.co']) {
        const started = Date.now();
        expect((await register(email)).status).toBe(202);
        expect(Date.now() - started).toBeGreaterThanOrEqual(floor - 10);
      }
      expect(emails()).toHaveLength(1);
    });

    it('6º cadastro do mesmo IP em 1 h → 429', async () => {
      for (let i = 0; i < 5; i++) expect((await register(`u${i}@x.co`)).status).toBe(202);
      const res = await register('u6@x.co');
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ code: 'rate_limited' });
    });

    it('falha do e-mail é registrada e o cadastro segue 202', async () => {
      const mailer = app.get<Mailer>(MAILER, { strict: false });
      vi.spyOn(mailer, 'sendConfirmation').mockRejectedValue(new Error('smtp fora'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const res = await register();
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('smtp fora'));
      expect(await db.select().from(users)).toHaveLength(1);
    });
  });

  describe('POST /auth/confirm', () => {
    it('confirma, devolve Me e abre a sessão (zc_session HttpOnly + zc_logged)', async () => {
      await register();
      const token = tokenOf(emails()[0]!.confirmUrl);
      const res = await post('/auth/confirm', { token });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        email: 'foo@example.com',
        role: 'user',
        emailConfirmed: true,
      });
      const cookies = (res.headers['set-cookie'] as unknown as string[]).join('\n');
      expect(cookies).toMatch(/zc_session=[^;]+;.*HttpOnly/);
      expect(cookies).toMatch(/zc_logged=1/);
      const me = await request(app.getHttpServer()).get('/me').set('Cookie', sessionCookie(res));
      expect(me.status).toBe(200);
    });

    it('segundo uso do mesmo token → 400 invalid_token', async () => {
      await register();
      const token = tokenOf(emails()[0]!.confirmUrl);
      expect((await post('/auth/confirm', { token })).status).toBe(200);
      const res = await post('/auth/confirm', { token });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'invalid_token',
        message: 'Este link de confirmação é inválido ou expirou.',
      });
    });

    it('duas confirmações simultâneas: uma passa e a outra falha', async () => {
      await register();
      const token = tokenOf(emails()[0]!.confirmUrl);
      const results = await Promise.all([
        post('/auth/confirm', { token }),
        post('/auth/confirm', { token }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    });

    it('token expirado → 400 invalid_token e o e-mail continua não confirmado', async () => {
      await register();
      const token = tokenOf(emails()[0]!.confirmUrl);
      await db.update(emailTokens).set({ expiresAt: new Date(Date.now() - 1000) });
      const res = await post('/auth/confirm', { token });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'invalid_token' });
      const [user] = await db.select().from(users);
      expect(user!.emailConfirmedAt).toBeNull();
    });

    it('token adulterado, vazio ou ausente → 400', async () => {
      await register();
      const token = tokenOf(emails()[0]!.confirmUrl);
      const adulterado = await post('/auth/confirm', { token: `${token}x` });
      expect(adulterado.status).toBe(400);
      expect(adulterado.body).toMatchObject({ code: 'invalid_token' });
      expect((await post('/auth/confirm', { token: '' })).status).toBe(400);
      expect((await post('/auth/confirm', {})).status).toBe(400);
    });
  });

  describe('POST /auth/resend-confirmation', () => {
    it('sem sessão → 401', async () => {
      expect((await post('/auth/resend-confirmation', {})).status).toBe(401);
    });

    it('não confirmado: 202, novo e-mail e o link antigo deixa de valer', async () => {
      await register();
      const first = tokenOf(emails()[0]!.confirmUrl);
      const login = await post('/auth/login', { email: 'foo@example.com', password: PASSWORD });
      const cookie = sessionCookie(login);
      const res = await post('/auth/resend-confirmation', {}, cookie);
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      expect(emails()).toHaveLength(2);
      expect((await post('/auth/confirm', { token: first })).status).toBe(400);
      expect(
        (await post('/auth/confirm', { token: tokenOf(emails()[1]!.confirmUrl) })).status,
      ).toBe(200);
    });

    it('falha do e-mail no reenvio: 502 email_send_failed, registra e o link antigo continua valendo', async () => {
      await register();
      const first = tokenOf(emails()[0]!.confirmUrl);
      const login = await post('/auth/login', { email: 'foo@example.com', password: PASSWORD });
      const mailer = app.get<Mailer>(MAILER, { strict: false });
      vi.spyOn(mailer, 'sendConfirmation').mockRejectedValue(new Error('smtp fora'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const res = await post('/auth/resend-confirmation', {}, sessionCookie(login));
      expect(res.status).toBe(502);
      expect(res.body).toMatchObject({
        code: 'email_send_failed',
        message: 'Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.',
      });
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('smtp fora'));
      // O token recém-criado é apagado; sobra só o do cadastro.
      expect(await db.select().from(emailTokens)).toHaveLength(1);
      vi.restoreAllMocks();
      expect((await post('/auth/confirm', { token: first })).status).toBe(200);
    });

    it('já confirmado: 202 sem enviar', async () => {
      const res = await confirmed();
      const out = await post('/auth/resend-confirmation', {}, sessionCookie(res));
      expect(out.status).toBe(202);
      expect(emails()).toHaveLength(1);
    });

    it('4º reenvio em 1 h → 429', async () => {
      await register();
      const login = await post('/auth/login', { email: 'foo@example.com', password: PASSWORD });
      const cookie = sessionCookie(login);
      for (let i = 0; i < 3; i++) {
        expect((await post('/auth/resend-confirmation', {}, cookie)).status).toBe(202);
      }
      expect((await post('/auth/resend-confirmation', {}, cookie)).status).toBe(429);
    });
  });

  describe('POST /auth/forgot-password', () => {
    it('conta existente: 202 {} e 1 e-mail com o link de redefinição', async () => {
      await confirmed();
      const res = await forgot();
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      const sent = resets();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.to).toBe('foo@example.com');
      expect(sent[0]!.resetUrl.startsWith(`${ORIGIN}/redefinir-senha?token=`)).toBe(true);
    });

    it('e-mail sem conta: 202 {} e nada é enviado', async () => {
      const res = await forgot('nao@existe.co');
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      expect(resets()).toHaveLength(0);
    });

    it('normaliza o e-mail', async () => {
      await confirmed();
      expect((await forgot(' FOO@Example.com ')).status).toBe(202);
      expect(resets()).toHaveLength(1);
    });

    it('segundo pedido em 1 h: 202 sem segundo e-mail', async () => {
      await confirmed();
      await forgot();
      const res = await forgot();
      expect(res.status).toBe(202);
      expect(resets()).toHaveLength(1);
    });

    it('6º pedido do mesmo IP em 1 h → 429', async () => {
      for (let i = 0; i < 5; i++) expect((await forgot(`u${i}@x.co`)).status).toBe(202);
      const res = await forgot('u6@x.co');
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ code: 'rate_limited' });
    });

    it('falha do envio: 202 e registra a mensagem', async () => {
      await confirmed();
      const mailer = app.get<Mailer>(MAILER, { strict: false });
      vi.spyOn(mailer, 'sendPasswordReset').mockRejectedValue(new Error('smtp fora'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const res = await forgot();
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('smtp fora'));
    });

    it('toda resposta espera o piso, com e sem conta', async () => {
      await confirmed();
      const floor = 300;
      app.get(AuthService, { strict: false }).registerMinResponseMs = floor;
      for (const email of ['foo@example.com', 'nao@existe.co']) {
        const started = Date.now();
        expect((await forgot(email)).status).toBe(202);
        expect(Date.now() - started).toBeGreaterThanOrEqual(floor - 10);
      }
    });

    it('grava o token reset_password válido por ~1 h', async () => {
      await confirmed();
      await forgot();
      const rows = await db.select().from(emailTokens);
      const row = rows.find((r) => r.purpose === 'reset_password')!;
      expect(row).toBeDefined();
      const delta = row.expiresAt.getTime() - Date.now();
      expect(delta).toBeGreaterThan(3600_000 - 60_000);
      expect(delta).toBeLessThanOrEqual(3600_000);
    });

    it('e-mail inválido → 400', async () => {
      expect((await post('/auth/forgot-password', { email: 'não-é-email' })).status).toBe(400);
    });
  });

  describe('POST /auth/reset-password', () => {
    const requestReset = async (email = 'foo@example.com') => {
      await forgot(email);
      return tokenOf(resets().at(-1)!.resetUrl);
    };

    it('token válido → 200 Me com sessão; senha nova entra e a antiga não', async () => {
      await confirmed();
      const token = await requestReset();
      const res = await reset(token);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ email: 'foo@example.com', emailConfirmed: true });
      expect((res.headers['set-cookie'] as unknown as string[]).join('\n')).toMatch(
        /zc_session=[^;]+;.*HttpOnly/,
      );
      const novo = await post('/auth/login', {
        email: 'foo@example.com',
        password: 'senha-nova-456',
      });
      expect(novo.status).toBe(200);
      const velho = await post('/auth/login', { email: 'foo@example.com', password: PASSWORD });
      expect(velho.status).toBe(401);
    });

    it('a sessão anterior deixa de valer', async () => {
      const first = await confirmed();
      const old = sessionCookie(first);
      const token = await requestReset();
      await reset(token);
      const me = await request(app.getHttpServer()).get('/me').set('Cookie', old);
      expect(me.status).toBe(401);
    });

    it('segundo uso → 400 invalid_token', async () => {
      await confirmed();
      const token = await requestReset();
      expect((await reset(token)).status).toBe(200);
      const res = await reset(token);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'invalid_token',
        message: 'Este link de redefinição é inválido ou expirou.',
      });
    });

    it('dois resets simultâneos: um passa e o outro falha', async () => {
      await confirmed();
      const token = await requestReset();
      const results = await Promise.all([reset(token), reset(token)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    });

    it('token expirado → 400', async () => {
      await confirmed();
      const token = await requestReset();
      await db.update(emailTokens).set({ expiresAt: new Date(Date.now() - 1000) });
      expect((await reset(token)).status).toBe(400);
    });

    it('token de confirmação não serve → 400', async () => {
      await register();
      const token = tokenOf(emails()[0]!.confirmUrl);
      expect((await reset(token)).status).toBe(400);
    });

    it('conta não confirmada passa a confirmada', async () => {
      await register();
      const token = await requestReset();
      const res = await reset(token);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ emailConfirmed: true });
    });

    it('outro token de reset pendente da mesma conta deixa de valer', async () => {
      await confirmed();
      const first = await requestReset();
      // O limite por e-mail impede um 2º pedido; semeia o segundo token direto no banco.
      const other = generateToken();
      const [user] = await db.select().from(users);
      await db.insert(emailTokens).values({
        userId: user!.id,
        tokenHash: other.hash,
        purpose: 'reset_password',
        expiresAt: new Date(Date.now() + 3600_000),
      });
      expect((await reset(first)).status).toBe(200);
      expect((await reset(other.token, 'outra-senha-789')).status).toBe(400);
    });

    it('senha de 9 caracteres → 400', async () => {
      await confirmed();
      const token = await requestReset();
      const res = await reset(token, '123456789');
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation_failed' });
    });

    it('11ª tentativa do mesmo IP em 15 min → 429', async () => {
      for (let i = 0; i < 10; i++) expect((await reset(`t${i}`)).status).toBe(400);
      expect((await reset('t11')).status).toBe(429);
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(async () => {
      await confirmed();
    });

    it('e-mail em outra caixa → 200 Me com cookies', async () => {
      const res = await post('/auth/login', { email: 'FOO@example.com', password: PASSWORD });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ email: 'foo@example.com', emailConfirmed: true });
      expect((res.headers['set-cookie'] as unknown as string[]).join('\n')).toMatch(
        /zc_session=.*HttpOnly/,
      );
    });

    it('senha errada e e-mail inexistente → 401 com a mesma mensagem', async () => {
      const wrong = await post('/auth/login', { email: 'foo@example.com', password: 'errada' });
      const ghost = await post('/auth/login', { email: 'nao@existe.co', password: 'errada' });
      expect(wrong.status).toBe(401);
      expect(ghost.status).toBe(401);
      expect(wrong.body).toMatchObject({
        code: 'invalid_credentials',
        message: 'E-mail ou senha incorretos.',
      });
      expect(ghost.body).toEqual(wrong.body);
    });

    it('6º login errado do mesmo e-mail em 15 min → 429', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await post('/auth/login', { email: 'foo@example.com', password: 'errada' });
        expect(res.status).toBe(401);
      }
      const res = await post('/auth/login', { email: 'foo@example.com', password: 'errada' });
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ code: 'rate_limited' });
    });

    it('11ª tentativa do mesmo IP (e-mails diferentes) → 429', async () => {
      for (let i = 0; i < 10; i++) {
        const res = await post('/auth/login', { email: `x${i}@x.co`, password: 'errada' });
        expect(res.status).toBe(401);
      }
      expect((await post('/auth/login', { email: 'y@x.co', password: 'errada' })).status).toBe(429);
    });

    it('corpo inválido → 400', async () => {
      expect((await post('/auth/login', { email: 'foo@example.com' })).status).toBe(400);
    });
  });

  describe('logout e /me', () => {
    it('logout → 204, limpa cookies e o cookie antigo dá 401 em /me', async () => {
      const login = await confirmed();
      const cookie = sessionCookie(login);
      const out = await post('/auth/logout', {}, cookie);
      expect(out.status).toBe(204);
      const cleared = (out.headers['set-cookie'] as unknown as string[]).join('\n');
      expect(cleared).toMatch(/zc_session=;.*Expires=Thu, 01 Jan 1970/);
      expect(cleared).toMatch(/zc_logged=;.*Expires=Thu, 01 Jan 1970/);
      const me = await request(app.getHttpServer()).get('/me').set('Cookie', cookie);
      expect(me.status).toBe(401);
    });

    it('logout sem sessão → 204', async () => {
      expect((await post('/auth/logout', {})).status).toBe(204);
    });

    it('usuário não confirmado acessa /me com emailConfirmed: false', async () => {
      await register();
      const login = await post('/auth/login', { email: 'foo@example.com', password: PASSWORD });
      const me = await request(app.getHttpServer()).get('/me').set('Cookie', sessionCookie(login));
      expect(me.status).toBe(200);
      expect(me.body as Me).toMatchObject({ email: 'foo@example.com', emailConfirmed: false });
      const [row] = await db.select().from(users).where(eq(users.email, 'foo@example.com'));
      expect((me.body as Me).id).toBe(row!.id);
    });

    it('GET /me sem sessão → 401', async () => {
      expect((await request(app.getHttpServer()).get('/me')).status).toBe(401);
    });
  });

  describe('cookie só no host da API (COOKIE_DOMAIN configurado)', () => {
    beforeEach(async () => {
      await app.close();
      app = await createApp(
        testEnv({ mailer: 'file', mailOutboxFile: outbox, cookieDomain: '.zerocast.dev' }),
      );
      db = app.get<Database>(DB);
      app.get(AuthService, { strict: false }).registerMinResponseMs = 0;
    });
    const setCookies = (res: request.Response) => res.headers['set-cookie'] as unknown as string[];
    const login = (email = 'foo@example.com') => post('/auth/login', { email, password: PASSWORD });

    it('login: zc_session sem Domain, zc_logged no domínio pai e apaga o zc_session antigo', async () => {
      await confirmed();
      const cookies = setCookies(await login());
      const session = cookies.filter((c) => c.startsWith('zc_session='));
      expect(session).toHaveLength(2);
      expect(session[0]).toMatch(/^zc_session=[^;]+;.*HttpOnly/);
      expect(session[0]).not.toMatch(/Domain=/i);
      expect(session[1]).toMatch(/^zc_session=;.*Domain=\.zerocast\.dev.*Expires=Thu, 01 Jan 1970/);
      expect(cookies.find((c) => c.startsWith('zc_logged='))).toMatch(
        /^zc_logged=1;.*Domain=\.zerocast\.dev/,
      );
    });

    it('logout apaga os três cookies', async () => {
      await confirmed();
      const out = await post('/auth/logout', {}, sessionCookie(await login()));
      expect(out.status).toBe(204);
      const cleared = setCookies(out);
      expect(cleared).toHaveLength(3);
      for (const c of cleared) expect(c).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(cleared[0]).toMatch(/^zc_session=;/);
      expect(cleared[0]).not.toMatch(/Domain=/i);
      expect(cleared[1]).toMatch(/^zc_session=;.*Domain=\.zerocast\.dev/);
      expect(cleared[2]).toMatch(/^zc_logged=;.*Domain=\.zerocast\.dev/);
    });

    it('dois zc_session, o primeiro revogado: /me usa o válido e reemite os cookies', async () => {
      await confirmed('velho@example.com');
      await confirmed('novo@example.com');
      const revoked = sessionCookie(await login('velho@example.com'));
      expect((await post('/auth/logout', {}, revoked)).status).toBe(204);
      const valid = sessionCookie(await login('novo@example.com'));
      const me = await request(app.getHttpServer())
        .get('/me')
        .set('Cookie', `${revoked}; ${valid}`);
      expect(me.status).toBe(200);
      expect((me.body as Me).email).toBe('novo@example.com');
      const reissued = setCookies(me).join('\n');
      expect(reissued).toContain(`${valid};`);
      expect(reissued).toMatch(/zc_session=;.*Domain=\.zerocast\.dev.*Expires=Thu, 01 Jan 1970/);
    });

    it('logout com dois zc_session revoga as duas sessões', async () => {
      await confirmed();
      const a = sessionCookie(await login());
      const b = sessionCookie(await login());
      expect((await post('/auth/logout', {}, `${a}; ${b}`)).status).toBe(204);
      for (const cookie of [a, b]) {
        const me = await request(app.getHttpServer()).get('/me').set('Cookie', cookie);
        expect(me.status).toBe(401);
      }
    });
  });

  it('POST sem Origin é barrado pelo CSRF', async () => {
    const res = await request(app.getHttpServer()).post('/auth/logout').send({});
    expect(res.status).toBe(403);
  });
});
