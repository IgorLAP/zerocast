import type { Metadata } from 'next';
import { PageTitle } from '../components/page-title';
import { fetchFilms } from '../lib/api/films';
import { HomeRows } from '../components/home-rows';
import { FilmCard } from '../components/film-card';

export const metadata: Metadata = { title: 'Catálogo' };

export const revalidate = 300;

export default async function Home() {
  const films = await fetchFilms();
  return (
    <>
      <PageTitle>Catálogo</PageTitle>
      <HomeRows films={films} />
      <ul className="film-grid">
        {films.map((film) => (
          <li key={film.slug}>
            <FilmCard film={film} />
          </li>
        ))}
      </ul>
    </>
  );
}
