import { describe, expect, it } from 'vitest';
import { getFilm, listFilms } from './index.js';

describe('catalog', () => {
  it('lista os 3 filmes na ordem esperada', () => {
    expect(listFilms().map((f) => f.slug)).toEqual(['big-buck-bunny', 'sintel', 'tears-of-steel']);
  });

  it('tem slugs únicos', () => {
    const slugs = listFilms().map((f) => f.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('segue a convenção de caminhos de master e poster', () => {
    for (const f of listFilms()) {
      expect(f.masterPath).toBe(`m/${f.slug}/master.m3u8`);
      expect(f.posterPath).toBe(`catalog/${f.slug}/poster.jpg`);
    }
  });

  it('tem legendas com caminho válido e no máximo uma default', () => {
    for (const f of listFilms()) {
      for (const s of f.subtitles) {
        expect(s.path).toMatch(/^catalog\/[a-z-]+\/subs\/[a-z-]+\.vtt$/);
      }
      expect(f.subtitles.filter((s) => s.default).length).toBeLessThanOrEqual(1);
    }
  });

  it('inclui licença CC BY 3.0 em todos os filmes', () => {
    for (const f of listFilms()) {
      expect(f.license.url).toBe('https://creativecommons.org/licenses/by/3.0/');
    }
  });

  it('getFilm encontra por slug', () => {
    expect(getFilm('sintel')?.title).toBe('Sintel');
  });

  it('getFilm retorna undefined para slug inexistente', () => {
    expect(getFilm('nao-existe')).toBeUndefined();
  });

  it('listFilms devolve cópia: mutar o resultado não afeta o catálogo', () => {
    listFilms().pop();
    expect(listFilms()).toHaveLength(3);
  });
});
