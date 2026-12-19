import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  announce: vi.fn(),
  token: 'tok123' as string | null,
}));
vi.mock('../../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../../lib/session-hint', () => ({ announceSessionChange: mock.announce }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mock.replace }),
  useSearchParams: () => ({ get: () => mock.token }),
}));

import { ResetPasswordForm } from './reset-password-form';

const INVALID = 'Este link de redefinição é inválido ou expirou.';

function submit() {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'senha-bem-longa' } });
  fireEvent.submit(
    screen.getByRole('button', { name: 'Redefinir senha' }).closest('form') as HTMLFormElement,
  );
}

describe('ResetPasswordForm', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    mock.replace.mockReset();
    mock.announce.mockReset();
    mock.token = 'tok123';
  });
  afterEach(cleanup);

  it('sem token mostra o alerta com link para pedir outro, sem formulário', () => {
    mock.token = null;
    render(<ResetPasswordForm />);
    expect(screen.getByRole('alert').textContent).toBe(INVALID);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/esqueci-senha');
    expect(screen.queryByLabelText('Nova senha')).toBeNull();
  });

  it('campo de senha tem os atributos esperados', () => {
    render(<ResetPasswordForm />);
    const input: HTMLInputElement = screen.getByLabelText('Nova senha');
    expect(input.minLength).toBe(10);
    expect(input.maxLength).toBe(128);
    expect(input.autocomplete).toBe('new-password');
  });

  it('sucesso envia token e senha, anuncia a sessão e vai para a home', async () => {
    mock.apiFetch.mockResolvedValue({ id: '1' });
    render(<ResetPasswordForm />);
    submit();
    await waitFor(() => expect(mock.replace).toHaveBeenCalledWith('/'));
    expect(mock.apiFetch).toHaveBeenCalledWith('/auth/reset-password', {
      method: 'POST',
      json: { token: 'tok123', password: 'senha-bem-longa' },
    });
    expect(mock.announce).toHaveBeenCalledTimes(1);
  });

  it('invalid_token mostra o alerta com link', async () => {
    mock.apiFetch.mockRejectedValue({ status: 400, code: 'invalid_token', message: 'x' });
    render(<ResetPasswordForm />);
    submit();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(INVALID);
    // O foco vem de um useEffect, que pode rodar depois de o alerta aparecer no DOM.
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(screen.getByRole('link').getAttribute('href')).toBe('/esqueci-senha');
    expect(screen.queryByLabelText('Nova senha')).toBeNull();
    expect(mock.replace).not.toHaveBeenCalled();
  });

  it('outro erro mostra a mensagem da API em role=alert', async () => {
    mock.apiFetch.mockRejectedValue({ status: 429, code: 'rate_limited', message: 'Calma.' });
    render(<ResetPasswordForm />);
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('Calma.');
    expect(screen.getByLabelText('Nova senha')).toBeTruthy();
    expect(mock.announce).not.toHaveBeenCalled();
  });
});
