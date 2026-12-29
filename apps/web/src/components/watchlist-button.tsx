'use client';

import type { WatchlistItem } from '@zerocast/contracts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api/client';
import { SESSION_CHANGED_EVENT, hasSessionHint } from '../lib/session-hint';

export function WatchlistButton({ filmSlug }: { filmSlug: string }) {
  // null: sem sessão ou ainda carregando (não renderiza).
  const [inList, setInList] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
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
    setFailed(false);
    setBusy(true);
    setInList(!previous);
    try {
      await apiFetch(`/me/list/${filmSlug}`, { method: previous ? 'DELETE' : 'PUT' });
    } catch {
      setInList(previous);
      setFailed(true);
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
      {failed && <p role="alert">Não foi possível atualizar a sua lista. Tente novamente.</p>}
    </div>
  );
}
