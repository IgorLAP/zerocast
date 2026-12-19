import type { DemoClip } from '@zerocast/contracts';
import { getFilm } from './catalog.js';

/** Duração dos clipes da demonstração; também a duração padrão do recorte no `media:clip`. */
export const CLIP_SECONDS = 20;

function clipOf(filmSlug: string, title: string): DemoClip {
  const film = getFilm(filmSlug);
  if (!film) throw new Error(`Filme ausente no catálogo: ${filmSlug}`);
  return {
    slug: `${filmSlug}-clip`,
    title,
    filmSlug,
    durationSeconds: CLIP_SECONDS,
    posterPath: film.posterPath,
  };
}

export const demoClips: readonly DemoClip[] = [
  clipOf('big-buck-bunny', 'Big Buck Bunny (clipe)'),
  clipOf('sintel', 'Sintel (clipe)'),
  clipOf('tears-of-steel', 'Tears of Steel (clipe)'),
];

export function getDemoClip(slug: string): DemoClip | undefined {
  return demoClips.find((c) => c.slug === slug);
}
