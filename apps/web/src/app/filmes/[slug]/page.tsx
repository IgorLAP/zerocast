import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFilm, listFilms } from '@zerocast/catalog';
import Link from 'next/link';
import { FilmAttribution } from '../../../components/film-attribution';
import { VideoPlayer } from '../../../components/player/video-player';
import { mediaUrl } from '../../../lib/media-url';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return listFilms().map(({ slug }) => ({ slug }));
}

async function loadFilm(params: Props['params']) {
  const { slug } = await params;
  return getFilm(slug) ?? notFound();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const film = await loadFilm(params);
  return { title: film.title, description: film.synopsis };
}

export default async function FilmPage({ params }: Props) {
  const film = await loadFilm(params);
  return (
    <article>
      <p>
        <Link href="/">
          <span aria-hidden="true">←</span> Voltar ao catálogo
        </Link>
      </p>
      <VideoPlayer
        src={mediaUrl(film.masterPath)}
        poster={mediaUrl(film.posterPath)}
        title={film.title}
        subtitles={film.subtitles.map(({ lang, label, path, default: isDefault }) => ({
          src: mediaUrl(path),
          lang,
          label,
          default: isDefault,
        }))}
      />
      <h1>{film.title}</h1>
      <p className="muted">
        <span>{film.year}</span> · <span>{Math.floor(film.durationSeconds / 60)} min</span>
      </p>
      <p>{film.synopsis}</p>
      <FilmAttribution license={film.license} />
    </article>
  );
}
