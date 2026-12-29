import { Injectable } from '@angular/core';
import type { ApiErrorCode } from '@zerocast/contracts';
import { environment } from '../../environments/environment';

export const NETWORK_ERROR_MESSAGE = 'Não foi possível falar com o servidor. Tente novamente.';

/** Erro da API (`{ code, message }`); `unknown` quando o corpo não é legível ou a rede falhou (status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | 'unknown',
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function toError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => undefined)) as
    | { code?: unknown; message?: unknown }
    | undefined;
  if (typeof body?.code === 'string' && typeof body.message === 'string') {
    return new ApiError(response.status, body.code as ApiErrorCode, body.message);
  }
  return new ApiError(response.status, 'unknown', NETWORK_ERROR_MESSAGE);
}

/** Cliente da API com o cookie de sessão (`credentials: 'include'`) e JSON nos dois sentidos. */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  /**
   * `cache: 'no-cache'` revalida com a API: necessário em rota pública com `Cache-Control`
   * (ex.: `GET /films`, 60 s), para o admin ver na hora o que acabou de salvar.
   */
  get<T>(path: string, options: { cache?: RequestCache } = {}): Promise<T> {
    return this.request<T>('GET', path, undefined, options.cache);
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PATCH', path, body);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    cache?: RequestCache,
  ): Promise<T> {
    const headers = new Headers({ Accept: 'application/json' });
    if (body !== undefined) headers.set('Content-Type', 'application/json');

    let response: Response;
    try {
      response = await fetch(`${environment.apiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'include',
        ...(cache ? { cache } : {}),
      });
    } catch {
      throw new ApiError(0, 'unknown', NETWORK_ERROR_MESSAGE);
    }

    if (!response.ok) throw await toError(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }
}

/** Mensagem pt-BR pronta para exibir: a da API, ou a padrão para qualquer outra falha. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : NETWORK_ERROR_MESSAGE;
}
