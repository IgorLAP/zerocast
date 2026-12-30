import { describe, expect, it } from 'vitest';
import { adminUrl } from './admin-url';

describe('adminUrl', () => {
  it('sem variável usa a URL de produção', () => {
    expect(adminUrl(undefined)).toBe('https://admin.zerocast.dev');
    expect(adminUrl('')).toBe('https://admin.zerocast.dev');
  });

  it('remove a barra final', () => {
    expect(adminUrl('http://localhost:4200/')).toBe('http://localhost:4200');
  });
});
