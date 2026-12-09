import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ apiFetch: vi.fn(), hasSessionHint: vi.fn() }));
vi.mock('../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../lib/session-hint', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/session-hint')>()),
  hasSessionHint: mock.hasSessionHint,
}));

import { WatchlistButton } from './watchlist-button';

const item = (filmSlug: string) => ({ filmSlug, addedAt: '2026-01-01T00:00:00Z' });

describe('WatchlistButton', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    mock.hasSessionHint.mockReset();
    mock.hasSessionHint.mockReturnValue(true);
  });
  afterEach(cleanup);

  it('sem sessão não renderiza nem chama a API', () => {
    mock.hasSessionHint.mockReturnValue(false);
    const { container } = render(<WatchlistButton filmSlug="sintel" />);
    expect(container.innerHTML).toBe('');
    expect(mock.apiFetch).not.toHaveBeenCalled();
  });

  it('alterna entre adicionar e remover chamando PUT e DELETE', async () => {
    mock.apiFetch.mockResolvedValueOnce([item('outro')]).mockResolvedValue(undefined);
    render(<WatchlistButton filmSlug="sintel" />);
    const add = await screen.findByRole('button', { name: 'Adicionar à minha lista' });
    expect(add.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(add);
    const remove = await screen.findByRole('button', { name: 'Remover da minha lista' });
    expect(remove.getAttribute('aria-pressed')).toBe('true');
    expect(mock.apiFetch).toHaveBeenCalledWith('/me/list/sintel', { method: 'PUT' });

    fireEvent.click(remove);
    await screen.findByRole('button', { name: 'Adicionar à minha lista' });
    expect(mock.apiFetch).toHaveBeenCalledWith('/me/list/sintel', { method: 'DELETE' });
  });

  it('começa marcado quando o filme já está na lista', async () => {
    mock.apiFetch.mockResolvedValue([item('sintel')]);
    render(<WatchlistButton filmSlug="sintel" />);
    expect(await screen.findByRole('button', { name: 'Remover da minha lista' })).toBeTruthy();
  });

  it('falha volta ao estado anterior e mostra mensagem curta', async () => {
    mock.apiFetch.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('x'));
    render(<WatchlistButton filmSlug="sintel" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar à minha lista' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/lista/));
    expect(
      screen.getByRole('button', { name: 'Adicionar à minha lista' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('falha ao carregar a lista não renderiza o botão', async () => {
    mock.apiFetch.mockRejectedValue(new Error('x'));
    const { container } = render(<WatchlistButton filmSlug="sintel" />);
    await waitFor(() => expect(mock.apiFetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
});
