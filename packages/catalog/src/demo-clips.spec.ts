import { describe, expect, it } from 'vitest';
import { CLIP_SECONDS, demoClips, getDemoClip, getFilm } from './index.js';

describe('demoClips', () => {
  it('tem 3 clipes, um por filme, nos slugs esperados', () => {
    expect(demoClips.map((c) => c.slug)).toEqual([
      'big-buck-bunny-clip',
      'sintel-clip',
      'tears-of-steel-clip',
    ]);
  });

  it('aponta para filmes existentes e reaproveita o poster do filme', () => {
    for (const c of demoClips) {
      const film = getFilm(c.filmSlug);
      expect(film).toBeDefined();
      expect(c.posterPath).toBe(film?.posterPath);
      expect(c.durationSeconds).toBeGreaterThan(0);
    }
  });

  it('clipes de 20 s, a duração de CLIP_SECONDS', () => {
    expect(CLIP_SECONDS).toBe(20);
    for (const c of demoClips) expect(c.durationSeconds).toBe(CLIP_SECONDS);
  });

  it('getDemoClip encontra por slug', () => {
    expect(getDemoClip('sintel-clip')?.filmSlug).toBe('sintel');
  });

  it('getDemoClip retorna undefined para slug desconhecido', () => {
    expect(getDemoClip('nao-existe')).toBeUndefined();
  });
});
