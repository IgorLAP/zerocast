'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api/client';
import { errorMessage, hasCode } from '../../lib/error-message';
import { announceSessionChange } from '../../lib/session-hint';

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const invalidRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (invalid) invalidRef.current?.focus();
  }, [invalid]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/auth/reset-password', { method: 'POST', json: { token, password } });
      announceSessionChange();
      router.replace('/');
    } catch (e) {
      if (hasCode(e, 'invalid_token')) setInvalid(true);
      else setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (!token || invalid) {
    return (
      <div>
        <p role="alert" tabIndex={-1} ref={invalidRef} className="zc-form-error">
          Este link de redefinição é inválido ou expirou.
        </p>
        <p>
          <Link href="/esqueci-senha">Pedir um novo link</Link>
        </p>
      </div>
    );
  }

  return (
    <form className="zc-form" onSubmit={onSubmit} aria-busy={busy}>
      <div className="zc-field">
        <label htmlFor="reset-password">Nova senha</label>
        <input
          id="reset-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby={error ? 'reset-password-hint reset-error' : 'reset-password-hint'}
        />
        <small id="reset-password-hint" className="zc-muted">
          mínimo de 10 caracteres
        </small>
      </div>
      {error && (
        <p role="alert" id="reset-error" className="zc-form-error">
          {error}
        </p>
      )}
      <button type="submit" className="zc-button" disabled={busy} aria-busy={busy}>
        Redefinir senha
      </button>
    </form>
  );
}
