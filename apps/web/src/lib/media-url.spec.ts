import { afterEach, describe, expect, it, vi } from 'vitest';
import { mediaUrl } from './media-url';

describe('mediaUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('junta base e caminho sem barra dupla', () => {
    expect(mediaUrl('catalog/x/master.m3u8', 'https://m.ex/')).toBe(
      'https://m.ex/catalog/x/master.m3u8',
    );
    expect(mediaUrl('/catalog/x/master.m3u8', 'https://m.ex')).toBe(
      'https://m.ex/catalog/x/master.m3u8',
    );
  });

  it('usa NEXT_PUBLIC_MEDIA_BASE_URL como base padrão', () => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://env.ex');
    expect(mediaUrl('a/b.jpg')).toBe('https://env.ex/a/b.jpg');
  });

  it('lança sem base configurada', () => {
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', '');
    expect(() => mediaUrl('a/b.jpg')).toThrow('NEXT_PUBLIC_MEDIA_BASE_URL não configurada');
  });
});
