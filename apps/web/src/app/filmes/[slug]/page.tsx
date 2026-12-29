import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { WatchlistButton } from '../../../components/watchlist-button';
import { FilmAttribution } from '../../../components/film-attribution';
import { VideoPlayer } from '../../../components/player/video-player';
import { fetchFilm, fetchFilms } from '../../../lib/api/films';
import { mediaUrl } from '../../../lib/media-url';

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 300;
export const dynamicParams = true;

export async function generateStaticParams() {
  return (await fetchFilms()).map(({ slug }) => ({ slug }));
}

async function loadFilm(params: Props['params']) {
  const { slug } = await params;
  return (await fetchFilm(slug)) ?? notFound();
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
        filmSlug={film.slug}
        subtitles={film.subtitles.map(({ lang, label, path, default: isDefault }) => ({
          src: mediaUrl(path),
          lang,
          label,
          default: isDefault,
        }))}
      />
      <h1>{film.title}</h1>
      <p className="zc-muted">
        <span>{film.year}</span> · <span>{Math.floor(film.durationSeconds / 60)} min</span>
      </p>
      <WatchlistButton filmSlug={film.slug} />
      <p>{film.synopsis}</p>
      <FilmAttribution license={film.license} />
    </article>
  );
}
