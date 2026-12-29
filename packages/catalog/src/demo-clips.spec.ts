import { describe, expect, it } from 'vitest';
import { CLIP_SECONDS, demoClips, findDemoClip, getDemoClip, getFilm } from './index.js';

const RETIRED = ['big-buck-bunny-clip', 'sintel-clip', 'tears-of-steel-clip'];

describe('demoClips', () => {
  it('tem 3 clipes ativos, nos slugs esperados', () => {
    expect(demoClips.map((c) => c.slug)).toEqual([
      'sprite-fright-clip',
      'spring-clip',
      'cosmos-laundromat-clip',
    ]);
    for (const c of demoClips) expect(c.retired).toBe(false);
  });

  it('cada clipe ativo tem crédito, licença e pôster próprios', () => {
    for (const c of demoClips) {
      expect(c.credit.url).toMatch(/^https:\/\//);
      expect(c.license.url).toMatch(/^https:\/\//);
      expect(c.posterPath).toBe(`demo/posters/${c.slug}.jpg`);
    }
  });

  it('crédito e licença de cada clipe ativo são os das páginas oficiais dos filmes', () => {
    const byClip = Object.fromEntries(
      demoClips.map((c) => [c.slug, { credit: c.credit, license: c.license }]),
    );
    expect(byClip).toEqual({
      'sprite-fright-clip': {
        credit: {
          work: 'Sprite Fright',
          author: 'Blender Foundation',
          url: 'https://studio.blender.org/films/sprite-fright/',
        },
        license: { name: 'CC BY 1.0', url: 'https://creativecommons.org/licenses/by/1.0/' },
      },
      'spring-clip': {
        credit: {
          work: 'Spring',
          author: 'Blender Foundation',
          url: 'https://cloud.blender.org/spring',
        },
        license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
      },
      'cosmos-laundromat-clip': {
        credit: {
          work: 'Cosmos Laundromat',
          author: 'Blender Foundation',
          url: 'https://gooseberry.blender.org/',
        },
        license: { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' },
      },
    });
  });

  it('clipes de 20 s, a duração de CLIP_SECONDS', () => {
    expect(CLIP_SECONDS).toBe(20);
    for (const c of demoClips) expect(c.durationSeconds).toBe(CLIP_SECONDS);
  });

  it('getDemoClip e findDemoClip devolvem o mesmo clipe ativo', () => {
    const clip = getDemoClip('spring-clip');
    expect(clip).toBeDefined();
    expect(findDemoClip('spring-clip')).toBe(clip);
  });

  it('clipe aposentado: getDemoClip não acha, findDemoClip acha com o pôster do filme', () => {
    expect(getDemoClip('sintel-clip')).toBeUndefined();
    expect(findDemoClip('sintel-clip')).toMatchObject({
      retired: true,
      title: 'Sintel (clipe)',
      posterPath: getFilm('sintel')?.posterPath,
    });
  });

  it('os três clipes antigos estão aposentados, com a licença do filme', () => {
    for (const slug of RETIRED) {
      const clip = findDemoClip(slug);
      const film = getFilm(slug.replace(/-clip$/, ''));
      expect(clip?.retired).toBe(true);
      expect(clip?.license).toEqual({ name: film?.license.name, url: film?.license.url });
      expect(clip?.posterPath).toBe(film?.posterPath);
    }
  });

  it('slugs únicos entre ativos e aposentados', () => {
    const slugs = [...demoClips.map((c) => c.slug), ...RETIRED];
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('slug desconhecido → undefined nas duas buscas', () => {
    expect(getDemoClip('nao-existe')).toBeUndefined();
    expect(findDemoClip('nao-existe')).toBeUndefined();
  });
});
