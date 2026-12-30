import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiUnavailableError, fetchFilm, fetchFilms } from './films';
import { testFilms } from './test-films';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('cliente do catálogo', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.ex/');
    // O CI exporta CATALOG_BUILD_FALLBACK=1 no step inteiro; cada teste parte sem ele.
    vi.stubEnv('CATALOG_BUILD_FALLBACK', '');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('fetchFilms devolve os filmes, revalida a cada 300 s e leva a tag catalog', async () => {
    fetchMock.mockResolvedValue(json(testFilms));
    await expect(fetchFilms()).resolves.toEqual(testFilms);
    expect(fetchMock).toHaveBeenCalledWith('https://api.ex/films', {
      next: { revalidate: 300, tags: ['catalog'] },
    });
  });

  it('fetchFilms rejeita com ApiUnavailableError em 500', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(fetchFilms()).rejects.toBeInstanceOf(ApiUnavailableError);
  });

  it('fetchFilms rejeita com ApiUnavailableError quando a rede falha', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(fetchFilms()).rejects.toBeInstanceOf(ApiUnavailableError);
  });

  it('com CATALOG_BUILD_FALLBACK=1 e falha, fetchFilms devolve []', async () => {
    vi.stubEnv('CATALOG_BUILD_FALLBACK', '1');
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(fetchFilms()).resolves.toEqual([]);
  });

  it('fetchFilm devolve o filme, com o slug codificado', async () => {
    fetchMock.mockResolvedValue(json(testFilms[1]));
    await expect(fetchFilm('sintel')).resolves.toEqual(testFilms[1]);
    expect(fetchMock).toHaveBeenCalledWith('https://api.ex/films/sintel', {
      next: { revalidate: 300, tags: ['catalog'] },
    });
  });

  it('fetchFilm devolve null em 404', async () => {
    fetchMock.mockResolvedValue(
      json({ statusCode: 404, code: 'not_found', message: 'Filme não encontrado' }, 404),
    );
    await expect(fetchFilm('x')).resolves.toBeNull();
  });

  it('fetchFilm rejeita com ApiUnavailableError em 500', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(fetchFilm('x')).rejects.toBeInstanceOf(ApiUnavailableError);
  });
});
