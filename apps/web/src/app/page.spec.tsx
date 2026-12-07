import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Home, { metadata } from './page';

describe('catálogo', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex');
  });

  it('renderiza um link por filme com pôster e destino /filmes/<slug>', () => {
    render(<Home />);
    const esperados = [
      ['Big Buck Bunny', 'big-buck-bunny'],
      ['Sintel', 'sintel'],
      ['Tears of Steel', 'tears-of-steel'],
    ] as const;
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(3);
    for (const [titulo, slug] of esperados) {
      const link = screen.getByRole('link', { name: titulo });
      expect(link.getAttribute('href')).toBe(`/filmes/${slug}`);
      const img = within(link).getByRole('img', { name: `Pôster de ${titulo}` });
      expect(img.getAttribute('src')).toBe(`https://m.ex/catalog/${slug}/poster.jpg`);
      expect(img.getAttribute('loading')).toBe('lazy');
    }
  });

  it('tem título de página', () => {
    expect(metadata.title).toBeTruthy();
  });
});
