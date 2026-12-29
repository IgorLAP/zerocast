'use client';

import type { Me } from '@zerocast/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api/client';
import { SESSION_CHANGED_EVENT, clearSessionHint, hasSessionHint } from '../lib/session-hint';

export function AccountMenu() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  const refresh = useCallback(() => {
    if (!hasSessionHint()) {
      setMe(null);
      return;
    }
    apiFetch<Me>('/me').then(setMe, () => setMe(null));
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

  if (!me) {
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
