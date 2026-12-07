import type { Metadata } from 'next';
import { listFilms } from '@zerocast/catalog';
import { FilmCard } from '../components/film-card';

export const metadata: Metadata = { title: 'Catálogo' };

export default function Home() {
  return (
    <>
      <h1>Catálogo</h1>
      <ul className="film-grid">
        {listFilms().map((film) => (
          <li key={film.slug}>
            <FilmCard film={film} />
          </li>
        ))}
      </ul>
    </>
  );
}
