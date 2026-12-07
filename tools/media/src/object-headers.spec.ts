import { describe, expect, it } from 'vitest';
import { headersFor } from './object-headers.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';

describe('headersFor', () => {
  it.each([
    ['m/x/master.m3u8', 'application/vnd.apple.mpegurl', 'public, max-age=60'],
    ['catalog/x/720p/index.m3u8', 'application/vnd.apple.mpegurl', 'public, max-age=60'],
    ['catalog/x/720p/seg_00001.m4s', 'video/iso.segment', IMMUTABLE],
    ['catalog/x/720p/init.mp4', 'video/mp4', IMMUTABLE],
    ['catalog/x/subs/pt.vtt', 'text/vtt; charset=utf-8', 'public, max-age=86400'],
    ['catalog/x/poster.jpg', 'image/jpeg', 'public, max-age=86400'],
  ])('%s', (key, contentType, cacheControl) => {
    expect(headersFor(key)).toEqual({ contentType, cacheControl });
  });

  it('lança para extensão desconhecida', () => {
    expect(() => headersFor('a/b.exe')).toThrow('Tipo de arquivo não suportado: a/b.exe');
  });

  it('não trata .mp4 que não seja init como suportado', () => {
    expect(() => headersFor('a/video.mp4')).toThrow('Tipo de arquivo não suportado');
  });
});
