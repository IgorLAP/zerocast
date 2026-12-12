import { BadRequestException, type INestApplication } from '@nestjs/common';
import { listFilms } from '@zerocast/catalog';
import type { Film } from '@zerocast/contracts';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { resetDb } from '../../test/setup-db.js';
import { createApp } from '../create-app.js';
import { DB, type Database } from '../db/db.module.js';
import { films } from '../db/schema.js';
import { seed } from '../db/seed.js';
import { testEnv } from '../testing/test-env.js';
import { FilmsRepository } from './films.repository.js';

describe('films', () => {
  let app: INestApplication;
  let db: Database;
  beforeEach(async () => {
    app = await createApp(testEnv());
    db = app.get<Database>(DB);
    await resetDb(db);
    await seed(db, {});
  });
  afterEach(async () => {
    await app.close();
  });

  it('GET /films devolve o catálogo no formato de listFilms()', async () => {
    const res = await request(app.getHttpServer()).get('/films');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    const body = res.body as Film[];
    expect(body.map((f) => f.slug)).toEqual(['big-buck-bunny', 'sintel', 'tears-of-steel']);
    for (const expected of listFilms()) {
      expect(body.find((f) => f.slug === expected.slug)).toEqual(expected);
    }
  });

  it('GET /films não lista filme não publicado', async () => {
    await db.update(films).set({ published: false }).where(eq(films.slug, 'sintel'));
    const res = await request(app.getHttpServer()).get('/films');
    expect((res.body as Film[]).map((f) => f.slug)).not.toContain('sintel');
  });

  it('GET /films/:slug devolve o filme', async () => {
    const res = await request(app.getHttpServer()).get('/films/sintel');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.body).toEqual(listFilms().find((f) => f.slug === 'sintel'));
  });

  it('GET /films/:slug devolve 404 para filme não publicado', async () => {
    await db.update(films).set({ published: false }).where(eq(films.slug, 'sintel'));
    const res = await request(app.getHttpServer()).get('/films/sintel');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found', message: 'Filme não encontrado.' });
  });

  it('GET /films/:slug devolve 404 not_found', async () => {
    const res = await request(app.getHttpServer()).get('/films/nao-existe');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found', message: 'Filme não encontrado.' });
    expect(res.headers['cache-control']).toBeUndefined();
  });

  describe('FilmsRepository', () => {
    let repo: FilmsRepository;
    beforeEach(() => {
      repo = new FilmsRepository(db);
    });
    const novo: Film = {
      slug: 'novo',
      title: 'Novo',
      synopsis: 'Sinopse.',
      year: 2000,
      durationSeconds: 60,
      posterPath: 'catalog/novo/poster.jpg',
      masterPath: 'm/novo/master.m3u8',
      subtitles: [
        { lang: 'pt', label: 'Português', path: 'catalog/novo/subs/pt.vtt', default: true },
      ],
      license: { name: 'CC0', url: 'https://example.com/cc0', credit: 'Autor' },
    };

    it('create persiste filme e legendas, exists e findBySlug refletem', async () => {
      expect(await repo.exists('novo')).toBe(false);
      expect(await repo.create(novo)).toEqual(novo);
      expect(await repo.exists('novo')).toBe(true);
      expect(await repo.findBySlug('novo')).toEqual(novo);
    });

    it('create com slug repetido → 400 validation_failed e não sobrescreve', async () => {
      await repo.create(novo);
      const error = await repo.create({ ...novo, title: 'Trocado' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual({
        code: 'validation_failed',
        message: 'Já existe um filme com esse slug.',
      });
      expect((await repo.findBySlug('novo'))?.title).toBe('Novo');
    });

    it('update altera campos e substitui legendas', async () => {
      await repo.create(novo);
      const subtitles = [{ lang: 'en', label: 'English', path: 'catalog/novo/subs/en.vtt' }];
      const license = { name: 'CC BY', url: 'https://example.com/by', credit: 'Outro autor' };
      const updated = await repo.update('novo', { title: 'Outro', subtitles, license });
      expect(updated).toEqual({ ...novo, title: 'Outro', subtitles, license });
    });

    it('update com patch vazio devolve o filme; slug inexistente devolve null', async () => {
      await repo.create(novo);
      expect(await repo.update('novo', {})).toEqual(novo);
      expect(await repo.update('nao-existe', { title: 'x' })).toBeNull();
    });

    it('findBySlug devolve null se não existe e inclui não publicados', async () => {
      expect(await repo.findBySlug('nao-existe')).toBeNull();
      await db.update(films).set({ published: false }).where(eq(films.slug, 'sintel'));
      expect(await repo.findBySlug('sintel')).not.toBeNull();
    });
  });
});
