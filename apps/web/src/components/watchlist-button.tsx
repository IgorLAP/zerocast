'use client';

import type { WatchlistItem } from '@zerocast/contracts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api/client';
import { SESSION_CHANGED_EVENT, hasSessionHint } from '../lib/session-hint';
import { toastError } from '../lib/toast';

export function WatchlistButton({ filmSlug }: { filmSlug: string }) {
  // null: sem sessão ou ainda carregando (não renderiza).
  const [inList, setInList] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    if (!hasSessionHint()) {
      setInList(null);
      return;
    }
    apiFetch<WatchlistItem[]>('/me/list').then(
      (items) => setInList(items.some((item) => item.filmSlug === filmSlug)),
      () => setInList(null),
    );
  }, [filmSlug]);

  useEffect(() => {
    refresh();
    window.addEventListener(SESSION_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, refresh);
  }, [refresh]);

  if (inList === null) return null;

  async function toggle() {
    const previous = inList;
    setBusy(true);
    setInList(!previous);
    try {
      await apiFetch(`/me/list/${filmSlug}`, { method: previous ? 'DELETE' : 'PUT' });
    } catch (e) {
      setInList(previous);
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="watchlist">
      <button
        type="button"
        className="zc-button"
        aria-pressed={inList}
        aria-busy={busy}
        disabled={busy}
        onClick={toggle}
      >
        {inList ? 'Remover da minha lista' : 'Adicionar à minha lista'}
      </button>
    </div>
  );
}
