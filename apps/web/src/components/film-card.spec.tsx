import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { testFilms } from '../lib/api/test-films';
import { FilmCard } from './film-card';

describe('FilmCard', () => {
  it('link acessível com pôster', () => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex');
    const film = testFilms[0]!;
    render(<FilmCard film={film} />);
    expect(screen.getByRole('link', { name: film.title }).getAttribute('href')).toBe(
      `/filmes/${film.slug}`,
    );
  });
});
