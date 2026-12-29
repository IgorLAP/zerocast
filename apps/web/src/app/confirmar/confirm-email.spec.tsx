import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  token: 'tok123' as string | null,
  hasSessionHint: vi.fn(),
}));
vi.mock('../../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../../lib/session-hint', () => ({
  hasSessionHint: mock.hasSessionHint,
  announceSessionChange: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mock.replace }),
  useSearchParams: () => ({ get: () => mock.token }),
}));
const toast = vi.hoisted(() => ({ toastError: vi.fn(), showToast: vi.fn() }));
vi.mock('../../lib/toast', () => toast);

import { ConfirmEmail } from './confirm-email';

const invalidToken = { status: 400, code: 'invalid_token', message: 'x' };

describe('ConfirmEmail', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    mock.replace.mockReset();
    mock.hasSessionHint.mockReset();
    mock.token = 'tok123';
    toast.toastError.mockReset();
  });
  afterEach(cleanup);

  it('token válido confirma, mostra a mensagem e redireciona', async () => {
    mock.apiFetch.mockResolvedValue({ id: '1' });
    render(<ConfirmEmail />);
    expect(await screen.findByText('E-mail confirmado!')).toBeTruthy();
    expect(mock.apiFetch).toHaveBeenCalledWith('/auth/confirm', {
      method: 'POST',
      json: { token: 'tok123' },
    });
    await waitFor(() => expect(mock.replace).toHaveBeenCalledWith('/'), { timeout: 3000 });
  });

  it('envia o token uma única vez sob StrictMode', async () => {
    mock.apiFetch.mockResolvedValue({ id: '1' });
    render(
      <StrictMode>
        <ConfirmEmail />
      </StrictMode>,
    );
    await screen.findByText('E-mail confirmado!');
    expect(mock.apiFetch).toHaveBeenCalledTimes(1);
  });

  it('invalid_token mostra o link inválido e o link para entrar', async () => {
    mock.hasSessionHint.mockReturnValue(false);
    mock.apiFetch.mockRejectedValue(invalidToken);
    render(<ConfirmEmail />);
    expect(await screen.findByText('Este link de confirmação é inválido ou expirou.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Entrar' }).getAttribute('href')).toBe('/entrar');
    expect(screen.queryByRole('button', { name: 'Reenviar e-mail de confirmação' })).toBeNull();
  });

  it('sem token mostra o link inválido sem chamar a API', async () => {
    mock.token = null;
    mock.hasSessionHint.mockReturnValue(false);
    render(<ConfirmEmail />);
    expect(await screen.findByText('Este link de confirmação é inválido ou expirou.')).toBeTruthy();
    expect(mock.apiFetch).not.toHaveBeenCalled();
  });

  it('com sessão oferece reenviar a confirmação', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockRejectedValueOnce(invalidToken);
    mock.apiFetch.mockResolvedValueOnce({});
    render(<ConfirmEmail />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reenviar e-mail de confirmação' }));
    expect(await screen.findByText('Enviamos um novo link de confirmação.')).toBeTruthy();
    expect(mock.apiFetch).toHaveBeenLastCalledWith('/auth/resend-confirmation', { method: 'POST' });
  });

  it('falha ao reenviar vira toast de erro, não alerta inline', async () => {
    mock.hasSessionHint.mockReturnValue(true);
    mock.apiFetch.mockRejectedValueOnce(invalidToken);
    const failure = { status: 429, code: 'rate_limited', message: 'Calma.' };
    mock.apiFetch.mockRejectedValueOnce(failure);
    render(<ConfirmEmail />);
    const button = await screen.findByRole('button', { name: 'Reenviar e-mail de confirmação' });
    fireEvent.click(button);
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith(failure));
    expect(screen.queryByText('Calma.')).toBeNull();
    // Só o aviso do link inválido continua inline; o botão volta para tentar de novo.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  });

  it('outro erro mostra a mensagem da API em role=alert', async () => {
    mock.hasSessionHint.mockReturnValue(false);
    mock.apiFetch.mockRejectedValue({ status: 0, code: 'internal', message: 'Sem rede.' });
    render(<ConfirmEmail />);
    expect((await screen.findByRole('alert')).textContent).toBe('Sem rede.');
  });
});
