'use client';

import type { Me } from '@zerocast/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ADMIN_URL } from '../../lib/admin-url';
import { apiFetch } from '../../lib/api/client';
import { errorMessage, isUnauthenticated } from '../../lib/error-message';
import { toastError } from '../../lib/toast';
import { announceSessionChange, clearSessionHint, hasSessionHint } from '../../lib/session-hint';

const LOGIN_REDIRECT = '/entrar?next=/conta';

export function AccountPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    if (!hasSessionHint()) {
      router.replace(LOGIN_REDIRECT);
      return;
    }
    apiFetch<Me>('/me').then(setMe, (e: unknown) => {
      if (isUnauthenticated(e)) router.replace(LOGIN_REDIRECT);
      else setLoadError(errorMessage(e));
    });
  }, [router]);

  async function resend() {
    setResending(true);
    try {
      await apiFetch('/auth/resend-confirmation', { method: 'POST' });
      setResendMessage('Enviamos um novo link de confirmação.');
    } catch (e) {
      toastError(e);
    } finally {
      setResending(false);
    }
  }

  async function toggleDemoAdmin(method: 'POST' | 'DELETE') {
    setDemoBusy(true);
    try {
      setMe(await apiFetch<Me>('/me/demo-admin', { method }));
    } catch (e) {
      toastError(e);
    } finally {
      setDemoBusy(false);
    }
  }

  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setDeleteError(null);
    try {
      await apiFetch('/me', { method: 'DELETE', json: { password } });
      clearSessionHint();
      announceSessionChange();
      router.replace('/');
    } catch (e) {
      setDeleteError(errorMessage(e));
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <p role="alert" className="zc-form-error">
        {loadError}
      </p>
    );
  }
  if (!me) {
    return (
      <p className="zc-loading" role="status" aria-busy="true">
        <span className="zc-spinner" aria-hidden="true" />
        <span className="zc-visually-hidden">Carregando…</span>
      </p>
    );
  }

  return (
    <div>
      <dl className="account-details">
        <dt>E-mail</dt>
        <dd>{me.email}</dd>
        <dt>Situação</dt>
        <dd>{me.emailConfirmed ? 'E-mail confirmado' : 'E-mail não confirmado'}</dd>
      </dl>
      {!me.emailConfirmed && !resendMessage && (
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

      <h2>Painel admin</h2>
      {me.role === 'user' ? (
        <>
          <p>Veja o painel de operação do zerocast em somente leitura.</p>
          <button
            type="button"
            className="zc-button"
            onClick={() => toggleDemoAdmin('POST')}
            disabled={!me.emailConfirmed || demoBusy}
            aria-busy={demoBusy}
            aria-describedby={me.emailConfirmed ? undefined : 'demo-admin-hint'}
          >
            Ver painel admin (modo demonstração)
          </button>
          {!me.emailConfirmed && (
            <p id="demo-admin-hint" className="zc-muted">
              Confirme seu e-mail para ver o painel admin.
            </p>
          )}
        </>
      ) : (
        <div className="zc-actions">
          <a href={ADMIN_URL}>Abrir o painel admin</a>
          {me.role === 'demo_admin' && (
            <button
              type="button"
              className="zc-button zc-button--secondary"
              onClick={() => toggleDemoAdmin('DELETE')}
              disabled={demoBusy}
              aria-busy={demoBusy}
            >
              Sair do modo demonstração
            </button>
          )}
        </div>
      )}

      <p>
        <Link href="/pipeline">Ver o pipeline em ação</Link>
      </p>

      <h2>Excluir minha conta</h2>
      {deleting ? (
        <form className="zc-form" onSubmit={deleteAccount} aria-busy={busy}>
          <p>Isto apaga sua conta e tudo ligado a ela, e não pode ser desfeito.</p>
          <div className="zc-field">
            <label htmlFor="delete-password">Senha</label>
            <input
              id="delete-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={deleteError ? 'delete-error' : undefined}
            />
          </div>
          {deleteError && (
            <p role="alert" id="delete-error" className="zc-form-error">
              {deleteError}
            </p>
          )}
          <div className="zc-actions">
            <button
              type="submit"
              className="zc-button zc-button--secondary"
              disabled={busy}
              aria-busy={busy}
            >
              Excluir definitivamente
            </button>
            <button
              type="button"
              className="zc-button"
              onClick={() => setDeleting(false)}
              disabled={busy}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="zc-button zc-button--secondary"
          onClick={() => setDeleting(true)}
        >
          Excluir minha conta
        </button>
      )}
    </div>
  );
}
