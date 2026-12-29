import { TestBed } from '@angular/core/testing';
import { ApiClient, ApiError, errorMessage, NETWORK_ERROR_MESSAGE } from './api';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApiClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let api: ApiClient;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    api = TestBed.inject(ApiClient);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('GET na URL da API com credentials: include e devolve o JSON', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: 'u1' }));

    await expect(api.get('/me')).resolves.toEqual({ id: 'u1' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.zerocast.dev/me');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('include');
    expect(init.body).toBeUndefined();
  });

  it('GET repassa o modo de cache pedido e, sem pedido, deixa o padrão do navegador', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, []));

    await api.get('/films', { cache: 'no-cache' });
    await api.get('/me');

    const [, withCache] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(withCache.cache).toBe('no-cache');
    const [, plain] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(plain.cache).toBeUndefined();
  });

  it('POST e PATCH mandam o corpo em JSON', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ok: true }));

    await api.post('/admin/cost-lock/release');
    await api.patch('/films/x', { title: 'Novo' });

    const [, postInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(postInit.method).toBe('POST');
    expect(postInit.credentials).toBe('include');
    expect(postInit.body).toBeUndefined();

    const [patchUrl, patchInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(patchUrl).toBe('https://api.zerocast.dev/films/x');
    expect(patchInit.method).toBe('PATCH');
    expect(patchInit.credentials).toBe('include');
    expect(patchInit.body).toBe(JSON.stringify({ title: 'Novo' }));
    expect(new Headers(patchInit.headers).get('Content-Type')).toBe('application/json');
  });

  it('204 devolve undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(api.post('/x', { a: 1 })).resolves.toBeUndefined();
  });

  it('erro { code, message } vira ApiError com status, code e message', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(403, { code: 'forbidden', message: 'Sem permissão.' }),
    );

    const error = await api.get('/admin/overview').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: 'forbidden', message: 'Sem permissão.' });
  });

  it('corpo de erro ilegível vira code unknown com a mensagem padrão', async () => {
    fetchMock.mockResolvedValue(new Response('<html>502</html>', { status: 502 }));

    const error = await api.get('/me').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: 'unknown', message: NETWORK_ERROR_MESSAGE });
    expect(NETWORK_ERROR_MESSAGE).toBe('Não foi possível falar com o servidor. Tente novamente.');
  });

  it('corpo JSON sem code/message também vira unknown', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'x' }));

    await expect(api.get('/me')).rejects.toMatchObject({
      status: 500,
      code: 'unknown',
      message: NETWORK_ERROR_MESSAGE,
    });
  });

  it('falha de rede vira ApiError status 0, unknown', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(api.get('/me')).rejects.toMatchObject({
      status: 0,
      code: 'unknown',
      message: NETWORK_ERROR_MESSAGE,
    });
  });

  it('errorMessage: a mensagem da API, ou a padrão para outra falha', () => {
    expect(errorMessage(new ApiError(403, 'forbidden', 'Sem permissão.'))).toBe('Sem permissão.');
    expect(errorMessage(new Error('boom'))).toBe(NETWORK_ERROR_MESSAGE);
  });
});
