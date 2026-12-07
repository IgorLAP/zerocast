import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FilmAttribution } from './film-attribution';

describe('FilmAttribution', () => {
  it('mostra crédito e link para a licença', () => {
    render(
      <FilmAttribution license={{ name: 'CC BY 3.0', url: 'https://l.ex/', credit: 'Blender' }} />,
    );
    expect(screen.getByText(/Blender/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CC BY 3.0' }).getAttribute('href')).toBe(
      'https://l.ex/',
    );
  });
});
