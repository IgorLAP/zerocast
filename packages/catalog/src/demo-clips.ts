import type { DemoClip } from '@zerocast/contracts';
import { getFilm } from './catalog.js';

/** Duração dos clipes da demonstração; também a duração padrão do recorte no `media:clip`. */
export const CLIP_SECONDS = 20;

/** Licenças CC BY, conforme a página oficial de cada filme. */
const CC_BY = {
  '1.0': { name: 'CC BY 1.0', url: 'https://creativecommons.org/licenses/by/1.0/' },
  '3.0': { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' },
  '4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
} as const;

/**
 * Clipe ativo de um filme aberto da Blender Foundation, fora do catálogo, com pôster próprio.
 * `attributionUrl` e `version` vêm da seção de licença da página oficial do filme.
 */
function blenderClip(
  slug: string,
  work: string,
  attributionUrl: string,
  version: keyof typeof CC_BY,
): DemoClip {
  return {
    slug,
    title: `${work} (clipe)`,
    durationSeconds: CLIP_SECONDS,
    posterPath: `demo/posters/${slug}.jpg`,
    credit: { work, author: 'Blender Foundation', url: attributionUrl },
    license: { ...CC_BY[version] },
    retired: false,
  };
}

/** Clipe aposentado: recorte de um filme do catálogo, com o pôster e a licença do filme. */
function retiredClip(filmSlug: string, projectPage: string): DemoClip {
  const film = getFilm(filmSlug);
  if (!film) throw new Error(`Filme ausente no catálogo: ${filmSlug}`);
  return {
    slug: `${filmSlug}-clip`,
    title: `${film.title} (clipe)`,
    durationSeconds: CLIP_SECONDS,
    posterPath: film.posterPath,
    credit: { work: film.title, author: 'Blender Foundation', url: projectPage },
    license: { name: film.license.name, url: film.license.url },
    retired: true,
  };
}

/**
 * Clipes que aceitam run novo. Licenças e atribuições conferidas pelo Igor em 2026-12-29 nas
 * páginas oficiais: Sprite Fright (CC BY 1.0, "(CC) Blender Foundation | studio.blender.org"),
 * Spring (CC BY 4.0, "© Blender Foundation | cloud.blender.org/spring") e Cosmos Laundromat
 * (CC BY 3.0, "(CC) Blender Foundation | gooseberry.blender.org").
 */
export const demoClips: readonly DemoClip[] = [
  blenderClip(
    'sprite-fright-clip',
    'Sprite Fright',
    'https://studio.blender.org/films/sprite-fright/',
    '1.0',
  ),
  blenderClip('spring-clip', 'Spring', 'https://cloud.blender.org/spring', '4.0'),
  blenderClip(
    'cosmos-laundromat-clip',
    'Cosmos Laundromat',
    'https://gooseberry.blender.org/',
    '3.0',
  ),
];

/** Clipes antigos: os runs feitos com eles continuam exibíveis, mas não se cria run novo. */
const retiredClips: readonly DemoClip[] = [
  retiredClip('big-buck-bunny', 'https://peach.blender.org/'),
  retiredClip('sintel', 'https://durian.blender.org/'),
  retiredClip('tears-of-steel', 'https://mango.blender.org/'),
];

/** Só clipe ativo: para criar run e recortar no `media:clip`. */
export function getDemoClip(slug: string): DemoClip | undefined {
  return demoClips.find((c) => c.slug === slug);
}

/** Clipe ativo ou aposentado: para exibir um run e para o worker converter. */
export function findDemoClip(slug: string): DemoClip | undefined {
  return getDemoClip(slug) ?? retiredClips.find((c) => c.slug === slug);
}
