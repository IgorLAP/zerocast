import { type INestApplication, Logger } from '@nestjs/common';
import type { Film, Role } from '@zerocast/contracts';
import { sessions as sessionsTable, users } from '@zerocast/db';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { SessionsService } from '../auth/sessions.service.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { seed } from '../db/seed.js';
import { testEnv } from '../testing/test-env.js';

const ORIGIN = 'http://localhost:3000';

const novo: Film = {
  slug: 'novo',
  title: 'Novo',
  synopsis: 'Sinopse.',
  year: 2000,
  durationSeconds: 60,
  posterPath: 'catalog/novo/poster.jpg',
  masterPath: 'm/novo/master.m3u8',
  subtitles: [{ lang: 'pt', label: 'Português', path: 'catalog/novo/subs/pt.vtt', default: true }],
  license: { name: 'CC0', url: 'https://example.com/cc0', credit: 'Autor' },
};

describe('films admin', () => {
  let app: INestApplication;
  let db: Database;
  let sessions: SessionsService;

  beforeEach(async () => {
    app = await createApp(testEnv());
    db = app.get<Database>(DB);
    sessions = app.get(SessionsService, { strict: false });
    await resetDb(db);
    await seed(db, {});
  });
  afterEach(async () => {
    await app.close();
  });

  async function cookieFor(role: Role): Promise<string> {
    const [user] = await db
      .insert(users)
      .values({ email: `${role}@x.co`, passwordHash: 'x', role })
      .returning({ id: users.id });
    const { token } = await sessions.create(user!.id);
    return `zc_session=${token}`;
  }

  const post = (body: unknown, cookie?: string) => {
    const req = request(app.getHttpServer()).post('/films').set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body as object);
  };
  const patch = (slug: string, body: unknown, cookie?: string) => {
    const req = request(app.getHttpServer()).patch(`/films/${slug}`).set('Origin', ORIGIN);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body as object);
  };

  it('POST /films sem sessão → 401 sem mexer nos cookies', async () => {
    const res = await post(novo);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      code: 'unauthenticated',
      message: 'Sua sessão expirou. Entre novamente.',
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  // Uma requisição atrasada com o token de uma sessão encerrada (ex.: salvamento de progresso com
  // keepalive) não pode apagar o cookie da sessão nova que o navegador já tem.
  it('POST /films com cookie inválido → 401 sem Set-Cookie', async () => {
    const res = await post(novo, 'zc_session=lixo');
    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it.each(['user', 'demo_admin'] as const)('POST /films como %s → 403 forbidden', async (role) => {
    const res = await post(novo, await cookieFor(role));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      message: 'Ação disponível apenas para o administrador.',
    });
  });

  it('POST /films como admin → 201 e o filme aparece em GET /films', async () => {
    const res = await post(novo, await cookieFor('admin'));
    expect(res.status).toBe(201);
    expect(res.body).toEqual(novo);
    const list = await request(app.getHttpServer()).get('/films');
    expect((list.body as Film[]).map((f) => f.slug)).toContain('novo');
  });

  it('POST /films com slug existente → 400 validation_failed, sem sobrescrever', async () => {
    const res = await post({ ...novo, slug: 'sintel', title: 'Trocado' }, await cookieFor('admin'));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation_failed',
      message: 'Já existe um filme com esse slug.',
    });
    const sintel = await request(app.getHttpServer()).get('/films/sintel');
    expect((sintel.body as Film).title).not.toBe('Trocado');
  });

  it('POST /films com corpo inválido → 400 validation_failed', async () => {
    const cookie = await cookieFor('admin');
    expect((await post({ ...novo, year: 'x' }, cookie)).status).toBe(400);
    expect((await post({ ...novo, slug: 'Slug Inválido' }, cookie)).status).toBe(400);
    expect((await post({ ...novo, subtitles: [{ lang: 'pt' }] }, cookie)).status).toBe(400);
    expect((await post({ ...novo, extra: 1 }, cookie)).status).toBe(400);
    const res = await post({ ...novo, license: { name: 'x' } }, cookie);
    expect(res.body).toMatchObject({ code: 'validation_failed' });
  });

  it('PATCH /films/:slug como admin → 200 com o filme atualizado', async () => {
    const res = await patch('sintel', { title: 'Sintel 2' }, await cookieFor('admin'));
    expect(res.status).toBe(200);
    expect((res.body as Film).title).toBe('Sintel 2');
    expect((res.body as Film).slug).toBe('sintel');
  });

  it('PATCH não aceita slug no corpo', async () => {
    const res = await patch('sintel', { slug: 'outro' }, await cookieFor('admin'));
    expect(res.status).toBe(400);
  });

  it('PATCH /films/nao-existe como admin → 404', async () => {
    const res = await patch('nao-existe', { title: 'x' }, await cookieFor('admin'));
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found', message: 'Filme não encontrado.' });
  });

  describe('aviso ao site (revalidação sob demanda)', () => {
    const fetchMock = vi.fn();
    const REVALIDATE_URL = 'http://localhost:3000/api/revalidate';
    const revalidations = () => fetchMock.mock.calls.filter(([url]) => url === REVALIDATE_URL);

    beforeEach(async () => {
      await app.close();
      app = await createApp(testEnv({ revalidateSecret: 's3gr3do' }));
      db = app.get<Database>(DB);
      sessions = app.get(SessionsService, { strict: false });
      fetchMock.mockReset();
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', fetchMock);
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('PATCH bem-sucedido avisa o site', async () => {
      const res = await patch('sintel', { title: 'Sintel 2' }, await cookieFor('admin'));
      expect(res.status).toBe(200);
      expect(revalidations()).toHaveLength(1);
    });

    it('POST bem-sucedido avisa o site', async () => {
      const res = await post(novo, await cookieFor('admin'));
      expect(res.status).toBe(201);
      expect(revalidations()).toHaveLength(1);
    });

    it('PATCH com aviso rejeitando ainda responde 200 com o filme', async () => {
      fetchMock.mockRejectedValue(new DOMException('x', 'TimeoutError'));
      const res = await patch('sintel', { title: 'Sintel 2' }, await cookieFor('admin'));
      expect(res.status).toBe(200);
      expect((res.body as Film).title).toBe('Sintel 2');
    });

    it('PATCH com o site respondendo 500 ainda responde 200 com o filme', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
      const res = await patch('sintel', { title: 'Sintel 2' }, await cookieFor('admin'));
      expect(res.status).toBe(200);
      expect((res.body as Film).title).toBe('Sintel 2');
    });

    it('PATCH que falha (404, 400, 403) não avisa', async () => {
      const admin = await cookieFor('admin');
      expect((await patch('nao-existe', { title: 'x' }, admin)).status).toBe(404);
      expect((await patch('sintel', { slug: 'outro' }, admin)).status).toBe(400);
      expect((await patch('sintel', { title: 'x' }, await cookieFor('demo_admin'))).status).toBe(
        403,
      );
      expect(revalidations()).toHaveLength(0);
    });
  });

  describe('sessão deslizante', () => {
    it('last_seen_at com 2 dias renova: Set-Cookie de zc_session e zc_logged com nova validade', async () => {
      const cookie = await cookieFor('admin');
      await db.update(sessionsTable).set({ lastSeenAt: new Date(Date.now() - 2 * 86_400_000) });
      const res = await patch('sintel', {}, cookie);
      expect(res.status).toBe(200);
      const [session] = await db.select().from(sessionsTable);
      const setCookie = (res.headers['set-cookie'] as unknown as string[]).join('; ');
      const token = cookie.split('=')[1]!;
      expect(setCookie).toContain(`zc_session=${token}`);
      expect(setCookie).toContain('zc_logged=1');
      expect(setCookie).toContain(`Expires=${session!.expiresAt.toUTCString()}`);
      expect(session!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    });

    it('sessão recente não reenvia cookies', async () => {
      const res = await patch('sintel', {}, await cookieFor('admin'));
      expect(res.status).toBe(200);
      expect(res.headers['set-cookie']).toBeUndefined();
    });
  });

  it('POST com mesmo slug enviado em paralelo: um 201 e o outro 400', async () => {
    const cookie = await cookieFor('admin');
    const results = await Promise.all([post(novo, cookie), post(novo, cookie)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
  });

  it('PATCH como demo_admin → 403; sem sessão → 401', async () => {
    expect((await patch('sintel', {}, await cookieFor('demo_admin'))).status).toBe(403);
    expect((await patch('sintel', {})).status).toBe(401);
  });
});
