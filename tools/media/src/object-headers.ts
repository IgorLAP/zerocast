export interface ObjectHeaders {
  contentType: string;
  cacheControl: string;
}

const IMMUTABLE = 'public, max-age=31536000, immutable';

export function headersFor(key: string): ObjectHeaders {
  if (key.endsWith('.m3u8')) {
    return { contentType: 'application/vnd.apple.mpegurl', cacheControl: 'public, max-age=60' };
  }
  if (key.endsWith('.m4s')) return { contentType: 'video/iso.segment', cacheControl: IMMUTABLE };
  if (key.endsWith('init.mp4')) return { contentType: 'video/mp4', cacheControl: IMMUTABLE };
  if (key.endsWith('.vtt')) {
    return { contentType: 'text/vtt; charset=utf-8', cacheControl: 'public, max-age=86400' };
  }
  if (key.endsWith('.jpg')) {
    return { contentType: 'image/jpeg', cacheControl: 'public, max-age=86400' };
  }
  throw new Error(`Tipo de arquivo não suportado: ${key}`);
}
