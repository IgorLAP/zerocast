import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiBaseUrl } from './config';

describe('apiBaseUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('remove a barra final', () => {
    expect(apiBaseUrl('https://api.ex/')).toBe('https://api.ex');
  });

  it('usa NEXT_PUBLIC_API_BASE_URL como padrão', () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://env.ex');
    expect(apiBaseUrl()).toBe('https://env.ex');
  });

  it('lança quando ausente', () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', '');
    expect(() => apiBaseUrl()).toThrow('NEXT_PUBLIC_API_BASE_URL não configurada');
  });
});
