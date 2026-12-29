'use client';

import type { Me } from '@zerocast/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api/client';
import { SESSION_CHANGED_EVENT, clearSessionHint, hasSessionHint } from '../lib/session-hint';

export function AccountMenu() {
  const router = useRouter();
  // `undefined`: o `/me` ainda não resolveu; `null`: visitante.
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const refresh = useCallback(() => {
    if (!hasSessionHint()) {
      setMe(null);
      return;
    }
    apiFetch<Me>('/me').then(setMe, (error: unknown) => {
      // Sessão inválida: apaga a dica velha (e o `data-session`). Rede ou 5xx não deslogam ninguém.
      if ((error as { status?: unknown } | null)?.status === 401) clearSessionHint();
      setMe(null);
    });
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener(SESSION_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, refresh);
  }, [refresh]);

  async function logout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Sai da UI mesmo se a API falhar; a sessão expira sozinha.
    }
    clearSessionHint();
    setMe(null);
    router.push('/');
  }

  if (me === undefined) {
    // Os dois vêm no primeiro render; o CSS (via `data-session` no <html>) mostra só o certo, sem salto.
    return (
      <>
        <span className="zc-skeleton account-skeleton" aria-hidden="true" />
        <Link className="account-anon" href="/entrar">
          Entrar
        </Link>
      </>
    );
  }
  if (me === null) {
    return <Link href="/entrar">Entrar</Link>;
  }
  return (
    <nav className="account-menu" aria-label="Conta">
      <span className="zc-muted">{me.email}</span>
      <Link href="/conta">Minha conta</Link>
      <button type="button" className="zc-link-button" onClick={logout}>
        Sair
      </button>
    </nav>
  );
}
