import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
vi.mock('next/navigation', () => ({ notFound }));

import FilmPage, { generateMetadata, generateStaticParams } from './page';

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

describe('página do filme', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex');
    notFound.mockClear();
  });

  it('generateStaticParams retorna os 3 slugs', () => {
    expect(generateStaticParams()).toEqual([
      { slug: 'big-buck-bunny' },
      { slug: 'sintel' },
      { slug: 'tears-of-steel' },
    ]);
  });

  it('mostra título, ano, duração, sinopse, atribuição e o espaço do player', async () => {
    render(await FilmPage(params('sintel')));
    expect(screen.getByRole('heading', { level: 1, name: 'Sintel' })).toBeTruthy();
    expect(screen.getByText('2010')).toBeTruthy();
    expect(screen.getByText('14 min')).toBeTruthy();
    expect(screen.getByText(/dragão que ela criou/)).toBeTruthy();
    const licenca = screen.getByRole('link', { name: 'CC BY 3.0' });
    expect(licenca.getAttribute('href')).toBe('https://creativecommons.org/licenses/by/3.0/');
    expect(screen.getByTestId('player-placeholder')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voltar ao catálogo/ }).getAttribute('href')).toBe('/');
  });

  it('chama notFound para slug inexistente', async () => {
    await expect(FilmPage(params('nao-existe'))).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
  });

  it('generateMetadata usa o título do filme e notFound para desconhecido', async () => {
    expect(await generateMetadata(params('sintel'))).toEqual({
      title: 'Sintel',
      description: expect.any(String),
    });
    await expect(generateMetadata(params('nao-existe'))).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
