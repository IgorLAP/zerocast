import type { Metadata } from 'next';
import { fetchFilms } from '../lib/api/films';
import { FilmCard } from '../components/film-card';

export const metadata: Metadata = { title: 'Catálogo' };

export const revalidate = 300;

export default async function Home() {
  const films = await fetchFilms();
  return (
    <>
      <h1>Catálogo</h1>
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
