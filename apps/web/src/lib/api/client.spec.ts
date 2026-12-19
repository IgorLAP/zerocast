import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clearSessionHint = vi.hoisted(() => vi.fn());
vi.mock('../session-hint', () => ({ clearSessionHint }));

import { ApiClientError, apiFetch } from './client';

const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('apiFetch', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.example.com/');
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    clearSessionHint.mockReset();
  });

  it('envia credenciais e JSON, e devolve o corpo', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: '1' }));
    const result = await apiFetch<{ id: string }>('/auth/login', {
      method: 'POST',
      json: { email: 'a@b.c' },
    });
    expect(result).toEqual({ id: '1' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.com/auth/login');
    expect(init.credentials).toBe('include');
    expect(init.body).toBe('{"email":"a@b.c"}');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('não define corpo nem content-type sem json', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await apiFetch('/me');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has('content-type')).toBe(false);
  });

  it('204 devolve undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiFetch('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('erro da API lança ApiClientError com code e message', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        statusCode: 400,
        code: 'validation_failed',
        message: 'Dados inválidos.',
      }),
    );
    const error = (await apiFetch('/x').catch((e: unknown) => e)) as ApiClientError;
    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({
      status: 400,
      code: 'validation_failed',
      message: 'Dados inválidos.',
    });
    expect(clearSessionHint).not.toHaveBeenCalled();
  });

  it('run_in_progress leva o runId do corpo para o erro', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, {
        statusCode: 409,
        code: 'run_in_progress',
        message: 'Já há uma conversão em andamento.',
        runId: 'r-1',
      }),
    );
    await expect(apiFetch('/pipeline/runs', { method: 'POST' })).rejects.toMatchObject({
      status: 409,
      code: 'run_in_progress',
      runId: 'r-1',
    });
  });

  it('401 limpa a dica de sessão', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { statusCode: 401, code: 'unauthenticated', message: 'Entre.' }),
    );
    await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401, code: 'unauthenticated' });
    expect(clearSessionHint).toHaveBeenCalledOnce();
  });

  it('401 de senha incorreta (invalid_credentials) mantém a dica de sessão', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { statusCode: 401, code: 'invalid_credentials', message: 'Senha incorreta.' }),
    );
    await expect(apiFetch('/me', { method: 'DELETE', json: { password: 'x' } })).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    expect(clearSessionHint).not.toHaveBeenCalled();
  });

  it('erro sem corpo JSON vira erro interno genérico', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 502 }));
    await expect(apiFetch('/x')).rejects.toMatchObject({
      status: 502,
      code: 'internal',
      message: 'Não foi possível falar com o servidor. Tente novamente.',
    });
  });

  it('falha de rede lança mensagem em pt-BR', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(apiFetch('/x')).rejects.toMatchObject({
      status: 0,
      code: 'internal',
      message: 'Não foi possível falar com o servidor. Tente novamente.',
    });
  });
});
