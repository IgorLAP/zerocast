import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../../lib/api/client', () => ({ apiFetch: mock.apiFetch }));

import { ForgotPasswordForm } from './forgot-password-form';

function submit() {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.com' } });
  fireEvent.submit(
    screen.getByRole('button', { name: 'Enviar link' }).closest('form') as HTMLFormElement,
  );
}

describe('ForgotPasswordForm', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
  });
  afterEach(cleanup);

  it('envia o e-mail e mostra a confirmação em role=status, sem o formulário', async () => {
    mock.apiFetch.mockResolvedValue({});
    render(<ForgotPasswordForm />);
    submit();
    expect((await screen.findByRole('status')).textContent).toBe(
      'Se houver uma conta com ana@example.com, enviamos um link para redefinir a senha. Ele vale por 1 hora.',
    );
    expect(mock.apiFetch).toHaveBeenCalledWith('/auth/forgot-password', {
      method: 'POST',
      json: { email: 'ana@example.com' },
    });
    expect(screen.queryByLabelText('E-mail')).toBeNull();
  });

  it('erro aparece em role=alert e mantém o formulário', async () => {
    mock.apiFetch.mockRejectedValue({ status: 429, code: 'rate_limited', message: 'Calma.' });
    render(<ForgotPasswordForm />);
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('Calma.');
    expect(screen.getByLabelText('E-mail')).toBeTruthy();
    const button: HTMLButtonElement = screen.getByRole('button', { name: 'Enviar link' });
    expect(button.disabled).toBe(false);
  });
});
