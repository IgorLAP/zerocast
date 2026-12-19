import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/client', () => ({ apiFetch }));

import { RegisterForm } from './register-form';

function fill(email = 'ana@example.com', password = 'senha-bem-longa') {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Criar conta' });
}

describe('RegisterForm', () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });
  afterEach(cleanup);

  it('botão desabilitado até aceitar a política', () => {
    render(<RegisterForm />);
    fill();
    expect(submitButton().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Li e aceito a/));
    expect(submitButton().disabled).toBe(false);
    expect(screen.getByRole('link', { name: 'política de privacidade' }).getAttribute('href')).toBe(
      '/privacidade',
    );
    expect(screen.getByText('mínimo de 10 caracteres')).toBeTruthy();
  });

  it('sucesso mostra a mensagem com o e-mail', async () => {
    apiFetch.mockResolvedValue({});
    render(<RegisterForm />);
    fill();
    fireEvent.click(screen.getByLabelText(/Li e aceito a/));
    fireEvent.submit(submitButton().closest('form') as HTMLFormElement);
    expect(
      await screen.findByText(
        'Enviamos uma mensagem para ana@example.com. Se a conta for nova, ela traz o link de confirmação, que vale por 24 horas. Se o e-mail já tinha conta, ela explica como entrar.',
      ),
    ).toBeTruthy();
    // O foco vem de um useEffect, que pode rodar depois de o texto aparecer no DOM.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('status')));
    expect(apiFetch).toHaveBeenCalledWith('/auth/register', {
      method: 'POST',
      json: { email: 'ana@example.com', password: 'senha-bem-longa', acceptedPrivacy: true },
    });
  });

  it('durante o envio desabilita o botão com aria-busy', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<RegisterForm />);
    fill();
    fireEvent.click(screen.getByLabelText(/Li e aceito a/));
    const button = submitButton();
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(button.getAttribute('aria-busy')).toBe('true');
    resolve({});
    await screen.findByText(/Enviamos uma mensagem/);
  });

  it('rate_limited mostra a mensagem da API em role=alert', async () => {
    apiFetch.mockRejectedValue(
      Object.assign(new Error('Muitas tentativas.'), { status: 429, code: 'rate_limited' }),
    );
    render(<RegisterForm />);
    fill();
    fireEvent.click(screen.getByLabelText(/Li e aceito a/));
    fireEvent.submit(submitButton().closest('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Muitas tentativas.');
    expect(screen.getByLabelText('Senha').getAttribute('aria-describedby')).toContain(alert.id);
  });
});
