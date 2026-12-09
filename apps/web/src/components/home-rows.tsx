'use client';

import type { Film, WatchProgress, WatchlistItem } from '@zerocast/contracts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api/client';
import { isInProgress } from '../lib/progress';
import { SESSION_CHANGED_EVENT, hasSessionHint } from '../lib/session-hint';
import { FilmCard } from './film-card';

interface Rows {
  continueWatching: Film[];
  list: Film[];
}

function pick(films: Film[], slugs: string[]): Film[] {
  return slugs.flatMap((slug) => films.find((film) => film.slug === slug) ?? []);
}

function Row({ title, films }: { title: string; films: Film[] }) {
  if (films.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      <ul className="film-grid">
        {films.map((film) => (
          <li key={film.slug}>
            <FilmCard film={film} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Fileiras personalizadas da home; só aparecem com sessão e depois que a API responde. */
export function HomeRows({ films }: { films: Film[] }) {
  const [rows, setRows] = useState<Rows | null>(null);

  const refresh = useCallback(() => {
    if (!hasSessionHint()) {
      setRows(null);
      return;
    }
    Promise.all([apiFetch<WatchProgress[]>('/me/progress'), apiFetch<WatchlistItem[]>('/me/list')]).then(
      ([progress, list]) =>
        setRows({
          continueWatching: pick(
            films,
            progress.filter(isInProgress).map((item) => item.filmSlug),
          ),
          list: pick(
            films,
            list.map((item) => item.filmSlug),
          ),
        }),
      () => setRows(null),
    );
  }, [films]);

  useEffect(() => {
    refresh();
    window.addEventListener(SESSION_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, refresh);
  }, [refresh]);

  if (!rows) return null;
  return (
    <>
      <Row title="Continuar assistindo" films={rows.continueWatching} />
      <Row title="Minha lista" films={rows.list} />
    </>
  );
}
