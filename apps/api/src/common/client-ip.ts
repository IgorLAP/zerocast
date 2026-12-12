import type { Request } from 'express';

/** IP do cliente: `cloudfront-viewer-address` (`ip:porta`) ou, na falta, `req.ip`. */
export function clientIp(req: Request): string {
  const header = req.headers['cloudfront-viewer-address'];
  const value = Array.isArray(header) ? header[0] : header;
  if (value) {
    const cut = value.lastIndexOf(':');
    if (cut > 0) return value.slice(0, cut);
  }
  return req.ip ?? 'unknown';
}
