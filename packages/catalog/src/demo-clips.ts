import type { DemoClip } from '@zerocast/contracts';
import { getFilm } from './catalog.js';

/** Duração dos clipes da demonstração; também a duração padrão do recorte no `media:clip`. */
export const CLIP_SECONDS = 20;

const CC_BY_4 = { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' };

/** Clipe ativo de um filme do Blender Studio, fora do catálogo, com pôster próprio. */
function blenderStudioClip(slug: string, work: string, filmPage: string): DemoClip {
  return {
    slug,
    title: `${work} (clipe)`,
    durationSeconds: CLIP_SECONDS,
    posterPath: `demo/posters/${slug}.jpg`,
    credit: { work, author: 'Blender Studio', url: filmPage },
    license: CC_BY_4,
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

/** Clipes que aceitam run novo. As licenças são conferidas pelo Igor antes do merge. */
export const demoClips: readonly DemoClip[] = [
  blenderStudioClip(
    'sprite-fright-clip',
    'Sprite Fright',
    'https://studio.blender.org/films/sprite-fright/',
  ),
  blenderStudioClip('spring-clip', 'Spring', 'https://studio.blender.org/films/spring/'),
  blenderStudioClip(
    'cosmos-laundromat-clip',
    'Cosmos Laundromat',
    'https://studio.blender.org/films/cosmos-laundromat/',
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
