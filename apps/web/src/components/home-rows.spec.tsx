import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testFilms } from '../lib/api/test-films';

const mock = vi.hoisted(() => ({ apiFetch: vi.fn(), hasSessionHint: vi.fn() }));
vi.mock('../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../lib/session-hint', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/session-hint')>()),
  hasSessionHint: mock.hasSessionHint,
}));

import { HomeRows } from './home-rows';

const progress = (filmSlug: string, positionSeconds: number) => ({
  filmSlug,
  positionSeconds,
  durationSeconds: 100,
  updatedAt: '2026-01-01T00:00:00Z',
});

function respond(progressItems: unknown[], listItems: unknown[]) {
  mock.apiFetch.mockImplementation(async (path: string) =>
    path === '/me/progress' ? progressItems : listItems,
  );
}

describe('HomeRows', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex');
    mock.apiFetch.mockReset();
    mock.hasSessionHint.mockReset();
    mock.hasSessionHint.mockReturnValue(true);
  });
  afterEach(cleanup);

  it('sem sessão não renderiza nada nem chama a API', () => {
    mock.hasSessionHint.mockReturnValue(false);
    const { container } = render(<HomeRows films={testFilms} />);
    expect(container.innerHTML).toBe('');
    expect(mock.apiFetch).not.toHaveBeenCalled();
  });

  it('mostra "Continuar assistindo" só com filmes em andamento, na ordem da API', async () => {
    respond([progress('tears-of-steel', 30), progress('sintel', 50), progress('big-buck-bunny', 99)], []);
    render(<HomeRows films={testFilms} />);
    const section = await screen.findByRole('region', { name: 'Continuar assistindo' });
    const links = Array.from(section.querySelectorAll('a')).map((a) => a.getAttribute('aria-label'));
    expect(links).toEqual(['Tears of Steel', 'Sintel']);
    expect(screen.queryByRole('region', { name: 'Minha lista' })).toBeNull();
  });

  it('mostra "Minha lista" e ignora slugs desconhecidos', async () => {
    respond([], [{ filmSlug: 'sintel', addedAt: 'x' }, { filmSlug: 'sumiu', addedAt: 'x' }]);
    render(<HomeRows films={testFilms} />);
    const section = await screen.findByRole('region', { name: 'Minha lista' });
    expect(section.querySelectorAll('a')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Continuar assistindo' })).toBeNull();
  });

  it('uma chamada falhando não esconde a outra fileira', async () => {
    mock.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/me/progress') throw new Error('x');
      return [{ filmSlug: 'sintel', addedAt: 'x' }];
    });
    render(<HomeRows films={testFilms} />);
    expect(await screen.findByRole('region', { name: 'Minha lista' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Continuar assistindo' })).toBeNull();
  });

  it('falha da API não renderiza nenhuma seção', async () => {
    mock.apiFetch.mockRejectedValue(new Error('x'));
    const { container } = render(<HomeRows films={testFilms} />);
    await waitFor(() => expect(mock.apiFetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.innerHTML).toBe('');
  });
});
