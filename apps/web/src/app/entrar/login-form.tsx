'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';
import { safeNext } from '../../lib/safe-next';
import { announceSessionChange } from '../../lib/session-hint';

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/auth/login', { method: 'POST', json: { email, password } });
      announceSessionChange();
      // O admin é outro site: sai do roteador do Next.
      if (next.startsWith('/')) router.push(next);
      else window.location.assign(next);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form className="zc-form" onSubmit={onSubmit} aria-busy={busy}>
      <div className="zc-field">
        <label htmlFor="login-email">E-mail</label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby={error ? 'login-error' : undefined}
        />
      </div>
      <div className="zc-field">
        <label htmlFor="login-password">Senha</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby={error ? 'login-error' : undefined}
        />
      </div>
      {error && (
        <p role="alert" id="login-error" className="zc-form-error">
          {error}
        </p>
      )}
      <button type="submit" className="zc-button" disabled={busy} aria-busy={busy}>
        Entrar
      </button>
      <p className="zc-muted">
        <Link href="/esqueci-senha">Esqueci minha senha</Link>
      </p>
      <p className="zc-muted">
        Ainda não tem conta? <Link href="/cadastro">Criar conta</Link>
      </p>
    </form>
  );
}
