import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  next: null as string | null,
}));
vi.mock('../../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../../lib/session-hint', () => ({ announceSessionChange: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mock.push }),
  useSearchParams: () => ({ get: () => mock.next }),
}));

import { LoginForm } from './login-form';

function submit() {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.com' } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-bem-longa' } });
  fireEvent.submit(
    screen.getByRole('button', { name: 'Entrar' }).closest('form') as HTMLFormElement,
  );
}

describe('LoginForm', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    mock.push.mockReset();
    mock.next = null;
  });
  afterEach(cleanup);

  it('sucesso vai para a home', async () => {
    mock.apiFetch.mockResolvedValue({ id: '1' });
    render(<LoginForm />);
    submit();
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/'));
    expect(mock.apiFetch).toHaveBeenCalledWith('/auth/login', {
      method: 'POST',
      json: { email: 'ana@example.com', password: 'senha-bem-longa' },
    });
  });

  it('respeita ?next= interno', async () => {
    mock.next = '/conta';
    mock.apiFetch.mockResolvedValue({ id: '1' });
    render(<LoginForm />);
    submit();
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/conta'));
  });

  it('ignora ?next= externo', async () => {
    mock.next = 'https://evil.example';
    mock.apiFetch.mockResolvedValue({ id: '1' });
    render(<LoginForm />);
    submit();
    await waitFor(() => expect(mock.push).toHaveBeenCalledWith('/'));
  });

  it('?next= do admin sai do Next com window.location.assign', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    try {
      mock.next = 'https://admin.zerocast.dev';
      mock.apiFetch.mockResolvedValue({ id: '1' });
      render(<LoginForm />);
      submit();
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://admin.zerocast.dev'));
      expect(mock.push).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('invalid_credentials mostra a mensagem em role=alert', async () => {
    mock.apiFetch.mockRejectedValue({
      status: 401,
      code: 'invalid_credentials',
      message: 'E-mail ou senha incorretos.',
    });
    render(<LoginForm />);
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('E-mail ou senha incorretos.');
    expect(mock.push).not.toHaveBeenCalled();
    const button: HTMLButtonElement = screen.getByRole('button', { name: 'Entrar' });
    expect(button.disabled).toBe(false);
  });

  it('tem link para esqueci minha senha', () => {
    render(<LoginForm />);
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' }).getAttribute('href')).toBe(
      '/esqueci-senha',
    );
  });
});
