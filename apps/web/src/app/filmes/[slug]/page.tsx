import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFilm, listFilms } from '@zerocast/catalog';
import { FilmAttribution } from '../../../components/film-attribution';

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
        <a href="/">← Voltar ao catálogo</a>
      </p>
      {/* Task 6 substitui este espaço pelo <VideoPlayer>. */}
      <div className="player-slot" data-testid="player-placeholder">
        Player em breve
      </div>
      <h1>{film.title}</h1>
      <p className="muted">
        <span>{film.year}</span> · <span>{Math.floor(film.durationSeconds / 60)} min</span>
      </p>
      <p>{film.synopsis}</p>
      <FilmAttribution license={film.license} />
    </article>
  );
}
