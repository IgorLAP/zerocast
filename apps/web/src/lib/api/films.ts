import type { Film } from '@zerocast/contracts';
import { apiBaseUrl } from './config';

const REVALIDATE_SECONDS = 300;

/** Tag do cache de dados do catálogo; a rota `POST /api/revalidate` a expira (ADR 0020). */
export const CATALOG_TAG = 'catalog';

export class ApiUnavailableError extends Error {
  constructor(detail: string) {
    super(`API indisponível: ${detail}`);
    this.name = 'ApiUnavailableError';
  }
}

async function request(path: string): Promise<Response> {
  try {
    return await fetch(`${apiBaseUrl()}${path}`, {
      next: { revalidate: REVALIDATE_SECONDS, tags: [CATALOG_TAG] },
    });
  } catch (error) {
    throw new ApiUnavailableError(error instanceof Error ? error.message : String(error));
  }
}

/** Só para o CI: sem API real, o build segue com catálogo vazio. */
function buildFallbackEnabled(): boolean {
  return process.env.CATALOG_BUILD_FALLBACK === '1';
}

export async function fetchFilms(): Promise<Film[]> {
  try {
    const response = await request('/films');
    if (!response.ok) throw new ApiUnavailableError(`GET /films respondeu ${response.status}`);
    return (await response.json()) as Film[];
  } catch (error) {
    if (buildFallbackEnabled()) return [];
    throw error;
  }
}

export async function fetchFilm(slug: string): Promise<Film | null> {
  const response = await request(`/films/${encodeURIComponent(slug)}`);
  if (response.status === 404) return null;
  if (!response.ok)
    throw new ApiUnavailableError(`GET /films/${slug} respondeu ${response.status}`);
  return (await response.json()) as Film;
}
