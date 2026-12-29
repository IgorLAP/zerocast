'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';

export function RegisterForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (sentTo) statusRef.current?.focus();
  }, [sentTo]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!accepted) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/auth/register', {
        method: 'POST',
        json: { email, password, acceptedPrivacy: true },
      });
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
        Enviamos uma mensagem para {sentTo}. Se a conta for nova, ela traz o link de confirmação,
        que vale por 24 horas. Se o e-mail já tinha conta, ela explica como entrar.
      </p>
    );
  }

  return (
    <form className="zc-form" onSubmit={onSubmit} aria-busy={busy}>
      <div className="zc-field">
        <label htmlFor="register-email">E-mail</label>
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="zc-field">
        <label htmlFor="register-password">Senha</label>
        <input
          id="register-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby={
            error ? 'register-password-hint register-error' : 'register-password-hint'
          }
        />
        <small id="register-password-hint" className="zc-muted">
          mínimo de 10 caracteres
        </small>
      </div>
      <div className="zc-field zc-field--check">
        <input
          id="register-privacy"
          type="checkbox"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
        />
        <label htmlFor="register-privacy">
          Li e aceito a <Link href="/privacidade">política de privacidade</Link>
        </label>
      </div>
      {error && (
        <p role="alert" id="register-error" className="zc-form-error">
          {error}
        </p>
      )}
      <button type="submit" className="zc-button" disabled={!accepted || busy} aria-busy={busy}>
        Criar conta
      </button>
    </form>
  );
}
