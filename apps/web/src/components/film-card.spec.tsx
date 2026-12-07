import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { listFilms } from '@zerocast/catalog';
import { FilmCard } from './film-card';

describe('FilmCard', () => {
  it('link acessível com pôster', () => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex');
    const film = listFilms()[0]!;
    render(<FilmCard film={film} />);
    expect(screen.getByRole('link', { name: film.title }).getAttribute('href')).toBe(
      `/filmes/${film.slug}`,
    );
  });
});
