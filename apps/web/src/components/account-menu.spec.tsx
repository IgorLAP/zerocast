import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  hasSessionHint: vi.fn(),
  clearSessionHint: vi.fn(),
  push: vi.fn(),
}));
vi.mock('../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mock.push }) }));
vi.mock('../lib/session-hint', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/session-hint')>()),
  hasSessionHint: mock.hasSessionHint,
  clearSessionHint: mock.clearSessionHint,
}));

import { announceSessionChange } from '../lib/session-hint';
import { AccountMenu } from './account-menu';

const me = { id: '1', email: 'ana@example.com', role: 'user', emailConfirmed: true };

describe('AccountMenu', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    mock.hasSessionHint.mockReset();
    mock.clearSessionHint.mockReset();
    mock.push.mockReset();
  });
  afterEach(cleanup);

  it('sem dica não chama /me e mostra só Entrar', () => {
    mock.hasSessionHint.mockReturnValue(false);
    const { container } = render(<AccountMenu />);
    expect(screen.getByRole('link', { name: 'Entrar' }).getAttribute('href')).toBe('/entrar');
    expect(container.querySelector('.zc-skeleton')).toBeNull();
    expect(mock.apiFetch).not.toHaveBeenCalled();
  });

  it('com dica e /me ok mostra e-mail e links', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockResolvedValue(me);
    render(<AccountMenu />);
    expect(await screen.findByText('ana@example.com')).toBeTruthy();
    expect(mock.apiFetch).toHaveBeenCalledWith('/me');
    expect(screen.getByRole('link', { name: 'Minha conta' }).getAttribute('href')).toBe('/conta');
    expect(screen.getByRole('button', { name: 'Sair' })).toBeTruthy();
  });

  it('com dica e /me pendente mostra o skeleton e ainda não o menu', () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockReturnValue(new Promise(() => {}));
    const { container } = render(<AccountMenu />);
    const skeleton = container.querySelector('.zc-skeleton.account-skeleton');
    expect(skeleton?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('nav[aria-label="Conta"]')).toBeNull();
    expect(container.querySelector('a.account-anon')?.getAttribute('href')).toBe('/entrar');
  });

  it('quando o /me resolve, o e-mail aparece e o skeleton some', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockResolvedValue(me);
    const { container } = render(<AccountMenu />);
    expect(await screen.findByText('ana@example.com')).toBeTruthy();
    expect(container.querySelector('.zc-skeleton')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull();
  });

  it('com dica e 401 volta a Entrar', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockRejectedValue({ status: 401, code: 'unauthenticated' });
    const { container } = render(<AccountMenu />);
    await waitFor(() => expect(container.querySelector('.zc-skeleton')).toBeNull());
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy();
  });

  it('erro diferente de 401 também mostra Entrar', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockRejectedValue(new Error('rede'));
    render(<AccountMenu />);
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeTruthy();
  });

  describe('falha do /me com a dica no cookie', () => {
    beforeEach(async () => {
      const actual =
        await vi.importActual<typeof import('../lib/session-hint')>('../lib/session-hint');
      mock.clearSessionHint.mockImplementation(actual.clearSessionHint);
      mock.hasSessionHint.mockReturnValue(true);
      document.cookie = 'zc_logged=1; Path=/';
      document.documentElement.setAttribute('data-session', '1');
    });
    afterEach(() => {
      document.cookie = 'zc_logged=; Max-Age=0; Path=/';
      document.documentElement.removeAttribute('data-session');
    });

    it('401 apaga a dica e o data-session', async () => {
      mock.apiFetch.mockRejectedValue({ status: 401, code: 'unauthenticated' });
      render(<AccountMenu />);
      expect(await screen.findByRole('link', { name: 'Entrar' })).toBeTruthy();
      expect(mock.clearSessionHint).toHaveBeenCalled();
      expect(document.cookie).not.toContain('zc_logged=1');
      expect(document.documentElement.hasAttribute('data-session')).toBe(false);
    });

    it.each([
      ['500', { status: 500, code: 'internal' }],
      ['rede', { status: 0, code: 'internal' }],
    ])('%s mantém a dica e o data-session e mostra Entrar', async (_, error) => {
      mock.apiFetch.mockRejectedValue(error);
      const { container } = render(<AccountMenu />);
      await waitFor(() => expect(container.querySelector('.zc-skeleton')).toBeNull());
      expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy();
      expect(mock.clearSessionHint).not.toHaveBeenCalled();
      expect(document.cookie).toContain('zc_logged=1');
      expect(document.documentElement.getAttribute('data-session')).toBe('1');
    });
  });

  it('Sair chama logout, limpa a dica e vai para a home', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockResolvedValueOnce(me).mockResolvedValueOnce(undefined);
    render(<AccountMenu />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/'));
    expect(mock.apiFetch).toHaveBeenLastCalledWith('/auth/logout', { method: 'POST' });
    expect(mock.clearSessionHint).toHaveBeenCalled();
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeTruthy();
  });

  it('Sair sai mesmo se a API falhar', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockResolvedValueOnce(me).mockRejectedValueOnce(new Error('rede'));
    render(<AccountMenu />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/'));
  });

  it('reage ao evento de mudança de sessão', async () => {
    mock.hasSessionHint.mockReturnValue(false);
    render(<AccountMenu />);
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockResolvedValue(me);
    act(() => announceSessionChange());
    expect(await screen.findByText('ana@example.com')).toBeTruthy();
  });
});
