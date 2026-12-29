'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (sentTo) statusRef.current?.focus();
  }, [sentTo]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/auth/forgot-password', { method: 'POST', json: { email } });
      setSentTo(email.trim().toLowerCase());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <p role="status" tabIndex={-1} ref={statusRef}>
        Se houver uma conta com {sentTo}, enviamos um link para redefinir a senha. Ele vale por 1
        hora.
      </p>
    );
  }

  return (
    <form className="zc-form" onSubmit={onSubmit} aria-busy={busy}>
      <div className="zc-field">
        <label htmlFor="forgot-email">E-mail</label>
        <input
          id="forgot-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby={error ? 'forgot-error' : undefined}
        />
      </div>
      {error && (
        <p role="alert" id="forgot-error" className="zc-form-error">
          {error}
        </p>
      )}
      <button type="submit" className="zc-button" disabled={busy} aria-busy={busy}>
        Enviar link
      </button>
      <p className="zc-muted">
        Lembrou a senha? <Link href="/entrar">Entrar</Link>
      </p>
    </form>
  );
}
