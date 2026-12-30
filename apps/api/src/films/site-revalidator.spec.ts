import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testEnv } from '../testing/test-env.js';
import { SiteRevalidator } from './site-revalidator.js';

describe('SiteRevalidator', () => {
  const fetchMock = vi.fn();
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const revalidator = (overrides = {}) =>
    new SiteRevalidator(testEnv({ revalidateSecret: 's3gr3do', ...overrides }));

  it('chama POST http://localhost:3000/api/revalidate com o cabeçalho', async () => {
    await revalidator().revalidateCatalog();
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/api/revalidate', {
      method: 'POST',
      headers: { 'x-revalidate-secret': 's3gr3do' },
      signal: expect.any(AbortSignal),
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('sem segredo não chama nada', async () => {
    await new SiteRevalidator(testEnv()).revalidateCatalog();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('status diferente de 204 loga warn e resolve', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await expect(revalidator().revalidateCatalog()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('401'));
  });

  it('erro de rede loga warn e resolve', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(revalidator().revalidateCatalog()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
  });

  it('timeout loga warn e resolve', async () => {
    fetchMock.mockRejectedValue(new DOMException('x', 'TimeoutError'));
    await expect(revalidator().revalidateCatalog()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TimeoutError'));
  });

  it('o warn não contém o segredo', async () => {
    fetchMock.mockResolvedValue(new Response('s3gr3do', { status: 500 }));
    await revalidator().revalidateCatalog();
    fetchMock.mockRejectedValue(new Error('falhou com s3gr3do'));
    await revalidator().revalidateCatalog();
    expect(warn).toHaveBeenCalledTimes(2);
    for (const args of warn.mock.calls) expect(JSON.stringify(args)).not.toContain('s3gr3do');
  });

  it('appBaseUrl com barra final não duplica a barra', async () => {
    await revalidator({ appBaseUrl: 'http://localhost:3000/' }).revalidateCatalog();
    expect(fetchMock.mock.calls[0]![0]).toBe('http://localhost:3000/api/revalidate');
  });
});
