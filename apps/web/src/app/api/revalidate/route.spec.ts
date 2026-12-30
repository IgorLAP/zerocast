import { revalidateTag } from 'next/cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

const post = (headers: Record<string, string> = {}) =>
  POST(new Request('http://localhost/api/revalidate', { method: 'POST', headers }));

describe('POST /api/revalidate', () => {
  beforeEach(() => {
    vi.mocked(revalidateTag).mockReset();
    vi.stubEnv('REVALIDATE_SECRET', 's3gr3do');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sem REVALIDATE_SECRET configurado responde 401', async () => {
    vi.stubEnv('REVALIDATE_SECRET', '');
    const response = await post({ 'x-revalidate-secret': 's3gr3do' });
    expect(response.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('sem cabeçalho responde 401', async () => {
    const response = await post();
    expect(response.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('segredo errado responde 401', async () => {
    const response = await post({ 'x-revalidate-secret': 's3gr3dX' });
    expect(response.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('segredo de tamanho diferente responde 401', async () => {
    const response = await post({ 'x-revalidate-secret': 's3g' });
    expect(response.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("segredo certo responde 204 e chama revalidateTag('catalog', { expire: 0 })", async () => {
    const response = await post({ 'x-revalidate-secret': 's3gr3do' });
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(revalidateTag).toHaveBeenCalledWith('catalog', { expire: 0 });
  });

  it('variável com quebra de linha no fim aceita o segredo sem ela', async () => {
    vi.stubEnv('REVALIDATE_SECRET', 's3gr3do\n');
    const response = await post({ 'x-revalidate-secret': 's3gr3do' });
    expect(response.status).toBe(204);
  });
});
