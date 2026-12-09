import type { Request } from 'express';
import { clientIp } from './client-ip.js';

const req = (header: string | undefined, ip: string | null = '10.0.0.1') =>
  ({
    headers: header ? { 'cloudfront-viewer-address': header } : {},
    ip: ip ?? undefined,
  }) as unknown as Request;

describe('clientIp', () => {
  it('remove a porta de um IPv4', () => {
    expect(clientIp(req('203.0.113.9:4567'))).toBe('203.0.113.9');
  });

  it('remove a porta de um IPv6', () => {
    expect(clientIp(req('2001:db8::1:443'))).toBe('2001:db8::1');
  });

  it('usa req.ip sem o cabeçalho', () => {
    expect(clientIp(req(undefined))).toBe('10.0.0.1');
  });

  it('usa req.ip se o cabeçalho não tiver porta', () => {
    expect(clientIp(req('semporta'))).toBe('10.0.0.1');
  });

  it('devolve "unknown" sem nenhuma informação', () => {
    expect(clientIp(req(undefined, null))).toBe('unknown');
  });
});
