import type { ApiError, ApiErrorCode } from '@zerocast/contracts';
import { NETWORK_ERROR_MESSAGE } from '../error-message';
import { clearSessionHint } from '../session-hint';
import { apiBaseUrl } from './config';

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    /** Com `run_in_progress`: o run ativo da conta. */
    readonly runId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

type ApiInit = RequestInit & { json?: unknown };

async function toError(response: Response): Promise<ApiClientError> {
  let body: Partial<ApiError> | undefined;
  try {
    body = (await response.json()) as Partial<ApiError>;
  } catch {
    body = undefined;
  }
  const message = typeof body?.message === 'string' ? body.message : NETWORK_ERROR_MESSAGE;
  const runId = typeof body?.runId === 'string' ? body.runId : undefined;
  return new ApiClientError(response.status, body?.code ?? 'internal', message, runId);
}

/** Chamada à API com cookies; 204 → `undefined`; não-2xx → `ApiClientError`; 401 `unauthenticated` limpa a dica de sessão. */
export async function apiFetch<T = unknown>(path: string, init: ApiInit = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const finalHeaders = new Headers(headers);
  let body = rest.body;
  if (json !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      ...rest,
      body,
      headers: finalHeaders,
      credentials: 'include',
    });
  } catch {
    throw new ApiClientError(0, 'internal', NETWORK_ERROR_MESSAGE);
  }

  if (!response.ok) {
    const error = await toError(response);
    // Só a sessão inválida derruba a dica; 401 de senha errada (invalid_credentials) não.
    if (error.status === 401 && error.code === 'unauthenticated') clearSessionHint();
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
