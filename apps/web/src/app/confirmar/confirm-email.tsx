'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api/client';
import { errorMessage, hasCode } from '../../lib/error-message';
import { announceSessionChange, hasSessionHint } from '../../lib/session-hint';

type State =
  | { kind: 'loading' }
  | { kind: 'ok' }
  | { kind: 'invalid' }
  | { kind: 'error'; message: string };

const REDIRECT_DELAY_MS = 1500;

export function ConfirmEmail() {
  const router = useRouter();
  const token = useSearchParams().get('token');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // O token é de uso único: StrictMode roda o efeito duas vezes, então só a primeira envia.
    if (started.current) return;
    started.current = true;
    if (!token) {
      setState({ kind: 'invalid' });
      return;
    }
    apiFetch('/auth/confirm', { method: 'POST', json: { token } }).then(
      () => {
        announceSessionChange();
        setState({ kind: 'ok' });
      },
      (e: unknown) =>
        setState(
          hasCode(e, 'invalid_token')
            ? { kind: 'invalid' }
            : { kind: 'error', message: errorMessage(e) },
        ),
    );
  }, [token]);

  useEffect(() => {
    if (state.kind !== 'ok') return;
    const timer = setTimeout(() => router.replace('/'), REDIRECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state, router]);

  async function resend() {
    setResending(true);
    setResendError(null);
    try {
      await apiFetch('/auth/resend-confirmation', { method: 'POST' });
      setResendMessage('Enviamos um novo link de confirmação.');
    } catch (e) {
      setResendError(errorMessage(e));
    } finally {
      setResending(false);
    }
  }

  switch (state.kind) {
    case 'loading':
      return (
        <p role="status" aria-busy="true">
          Confirmando seu e-mail…
        </p>
      );
    case 'ok':
      return <p role="status">E-mail confirmado!</p>;
    case 'error':
      return (
        <p role="alert" className="zc-form-error">
          {state.message}
        </p>
      );
    case 'invalid':
      return (
        <div>
          <p role="alert" className="zc-form-error">
            Este link de confirmação é inválido ou expirou.
          </p>
          <p>
            <Link href="/entrar">Entrar</Link>
          </p>
          {hasSessionHint() && !resendMessage && (
            <button
              type="button"
              className="zc-button"
              onClick={resend}
              disabled={resending}
              aria-busy={resending}
            >
              Reenviar e-mail de confirmação
            </button>
          )}
          {resendMessage && <p role="status">{resendMessage}</p>}
          {resendError && (
            <p role="alert" className="zc-form-error">
              {resendError}
            </p>
          )}
        </div>
      );
  }
}
