import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  hasSessionHint: vi.fn(),
  clearSessionHint: vi.fn(),
}));
vi.mock('../../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../../lib/session-hint', () => ({
  hasSessionHint: mock.hasSessionHint,
  clearSessionHint: mock.clearSessionHint,
  announceSessionChange: vi.fn(),
}));
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ toastError: vi.fn(), showToast: vi.fn() }));
vi.mock('../../lib/toast', () => toast);

import { ADMIN_URL } from '../../lib/admin-url';
import { AccountPage } from './account-page';

const me = { id: '1', email: 'ana@example.com', role: 'user', emailConfirmed: true };

describe('AccountPage', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    toast.toastError.mockReset();
    router.replace.mockReset();
    mock.clearSessionHint.mockReset();
    mock.hasSessionHint.mockReturnValue(true);
  });
  afterEach(cleanup);

  it('enquanto carrega mostra o spinner com o texto Carregando… para leitor de tela', () => {
    mock.apiFetch.mockReturnValue(new Promise(() => {}));
    render(<AccountPage />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Carregando…');
    expect(status.querySelector('.zc-spinner')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('sem dica de sessão redireciona para entrar', async () => {
    mock.hasSessionHint.mockReturnValue(false);
    render(<AccountPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/entrar?next=/conta'));
    expect(mock.apiFetch).not.toHaveBeenCalled();
  });

  it('401 redireciona para entrar', async () => {
    mock.apiFetch.mockRejectedValue({ status: 401, code: 'unauthenticated', message: 'x' });
    render(<AccountPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/entrar?next=/conta'));
  });

  it('outro erro de carregamento aparece em role=alert', async () => {
    mock.apiFetch.mockRejectedValue({ status: 0, code: 'internal', message: 'Sem rede.' });
    render(<AccountPage />);
    expect((await screen.findByRole('alert')).textContent).toBe('Sem rede.');
  });

  it('mostra e-mail, confirmação e o link da demonstração', async () => {
    mock.apiFetch.mockResolvedValue(me);
    render(<AccountPage />);
    expect(await screen.findByText('ana@example.com')).toBeTruthy();
    expect(screen.getByText('E-mail confirmado')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Ver o pipeline em ação' });
    expect(link.getAttribute('href')).toBe('/pipeline');
    expect(screen.queryByRole('button', { name: 'Reenviar e-mail de confirmação' })).toBeNull();
  });

  it('e-mail não confirmado oferece reenvio', async () => {
    mock.apiFetch.mockResolvedValueOnce({ ...me, emailConfirmed: false });
    mock.apiFetch.mockResolvedValueOnce({});
    render(<AccountPage />);
    expect(await screen.findByText('E-mail não confirmado')).toBeTruthy();
    const button: HTMLButtonElement = screen.getByRole('button', {
      name: 'Reenviar e-mail de confirmação',
    });
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(await screen.findByText('Enviamos um novo link de confirmação.')).toBeTruthy();
    expect(mock.apiFetch).toHaveBeenLastCalledWith('/auth/resend-confirmation', { method: 'POST' });
  });

  it('falha no reenvio vira toast, não alerta inline', async () => {
    const error = { status: 429, code: 'rate_limited', message: 'Calma.' };
    mock.apiFetch.mockResolvedValueOnce({ ...me, emailConfirmed: false });
    mock.apiFetch.mockRejectedValueOnce(error);
    render(<AccountPage />);
    const button = await screen.findByRole('button', { name: 'Reenviar e-mail de confirmação' });
    fireEvent.click(button);
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith(error));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  async function openDelete(): Promise<HTMLButtonElement> {
    mock.apiFetch.mockResolvedValueOnce(me);
    render(<AccountPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-bem-longa' } });
    return screen.getByRole('button', { name: 'Excluir definitivamente' });
  }

  it('exclusão com senha errada mostra o erro', async () => {
    const confirmButton = await openDelete();
    mock.apiFetch.mockRejectedValueOnce({
      status: 401,
      code: 'invalid_credentials',
      message: 'Senha incorreta.',
    });
    fireEvent.click(confirmButton);
    expect((await screen.findByRole('alert')).textContent).toBe('Senha incorreta.');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('exclusão com sucesso limpa a dica e vai para a home', async () => {
    const confirmButton = await openDelete();
    mock.apiFetch.mockResolvedValueOnce(undefined);
    fireEvent.click(confirmButton);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(mock.apiFetch).toHaveBeenLastCalledWith('/me', {
      method: 'DELETE',
      json: { password: 'senha-bem-longa' },
    });
    expect(mock.clearSessionHint).toHaveBeenCalled();
  });

  it('cancelar fecha a confirmação', async () => {
    await openDelete();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('button', { name: 'Excluir definitivamente' })).toBeNull();
  });

  describe('painel admin', () => {
    const ACTIVATE = 'Ver painel admin (modo demonstração)';
    const LEAVE = 'Sair do modo demonstração';
    const OPEN = 'Abrir o painel admin';

    function adminLink(): HTMLElement {
      return screen.getByRole('link', { name: OPEN });
    }

    it('user confirmado vê o texto e o botão de ativar, sem link', async () => {
      mock.apiFetch.mockResolvedValueOnce(me);
      render(<AccountPage />);
      expect(
        await screen.findByText('Veja o painel de operação do zerocast em somente leitura.'),
      ).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Painel admin' })).toBeTruthy();
      const button: HTMLButtonElement = screen.getByRole('button', { name: ACTIVATE });
      expect(button.disabled).toBe(false);
      expect(screen.queryByRole('link', { name: OPEN })).toBeNull();
      expect(screen.queryByRole('button', { name: LEAVE })).toBeNull();
    });

    it('user não confirmado vê o botão desabilitado com a explicação', async () => {
      mock.apiFetch.mockResolvedValueOnce({ ...me, emailConfirmed: false });
      render(<AccountPage />);
      const button: HTMLButtonElement = await screen.findByRole('button', { name: ACTIVATE });
      expect(button.disabled).toBe(true);
      const hintId = button.getAttribute('aria-describedby');
      expect(hintId).toBeTruthy();
      expect(document.getElementById(hintId as string)?.textContent).toBe(
        'Confirme seu e-mail para ver o painel admin.',
      );
      expect(screen.queryByRole('link', { name: OPEN })).toBeNull();
    });

    it('demo_admin vê o link e o botão de sair', async () => {
      mock.apiFetch.mockResolvedValueOnce({ ...me, role: 'demo_admin' });
      render(<AccountPage />);
      const leave = await screen.findByRole('button', { name: LEAVE });
      expect(leave.className).toContain('zc-button--secondary');
      expect(adminLink().getAttribute('href')).toBe(ADMIN_URL);
      expect(screen.queryByRole('button', { name: ACTIVATE })).toBeNull();
    });

    it('admin vê só o link', async () => {
      mock.apiFetch.mockResolvedValueOnce({ ...me, role: 'admin' });
      render(<AccountPage />);
      expect((await screen.findByRole('link', { name: OPEN })).getAttribute('href')).toBe(
        ADMIN_URL,
      );
      expect(screen.queryByRole('button', { name: ACTIVATE })).toBeNull();
      expect(screen.queryByRole('button', { name: LEAVE })).toBeNull();
    });

    it('ativar chama POST /me/demo-admin e mostra o link', async () => {
      mock.apiFetch.mockResolvedValueOnce(me);
      render(<AccountPage />);
      const button: HTMLButtonElement = await screen.findByRole('button', { name: ACTIVATE });
      mock.apiFetch.mockResolvedValueOnce({ ...me, role: 'demo_admin' });
      fireEvent.click(button);
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect((await screen.findByRole('link', { name: OPEN })).getAttribute('href')).toBe(
        ADMIN_URL,
      );
      expect(mock.apiFetch).toHaveBeenLastCalledWith('/me/demo-admin', { method: 'POST' });
      expect(screen.getByRole('button', { name: LEAVE })).toBeTruthy();
    });

    it('sair chama DELETE /me/demo-admin e volta o botão de ativar', async () => {
      mock.apiFetch.mockResolvedValueOnce({ ...me, role: 'demo_admin' });
      render(<AccountPage />);
      const leave: HTMLButtonElement = await screen.findByRole('button', { name: LEAVE });
      mock.apiFetch.mockResolvedValueOnce(me);
      fireEvent.click(leave);
      expect(leave.disabled).toBe(true);
      expect(await screen.findByRole('button', { name: ACTIVATE })).toBeTruthy();
      expect(mock.apiFetch).toHaveBeenLastCalledWith('/me/demo-admin', { method: 'DELETE' });
      expect(screen.queryByRole('link', { name: OPEN })).toBeNull();
    });

    it('falha ao ativar vira toast e reabilita o botão', async () => {
      const error = {
        status: 403,
        code: 'email_not_confirmed',
        message: 'Confirme seu e-mail para ver o painel admin.',
      };
      mock.apiFetch.mockResolvedValueOnce(me);
      render(<AccountPage />);
      const button: HTMLButtonElement = await screen.findByRole('button', { name: ACTIVATE });
      mock.apiFetch.mockRejectedValueOnce(error);
      fireEvent.click(button);
      await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith(error));
      expect(button.disabled).toBe(false);
      expect(screen.queryByRole('link', { name: OPEN })).toBeNull();
    });

    it('falha ao sair vira toast e mantém o modo demonstração', async () => {
      const error = { status: 0, code: 'internal', message: 'Sem rede.' };
      mock.apiFetch.mockResolvedValueOnce({ ...me, role: 'demo_admin' });
      render(<AccountPage />);
      const leave: HTMLButtonElement = await screen.findByRole('button', { name: LEAVE });
      mock.apiFetch.mockRejectedValueOnce(error);
      fireEvent.click(leave);
      await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith(error));
      expect(leave.disabled).toBe(false);
      expect(adminLink()).toBeTruthy();
    });
  });
});
