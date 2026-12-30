import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

const ADMIN = 'https://admin.zerocast.dev';

describe('safeNext', () => {
  it.each([
    ['/conta', '/conta'],
    ['/filmes/sintel?a=1', '/filmes/sintel?a=1'],
  ])('aceita caminho interno %s', (input, expected) => {
    expect(safeNext(input, ADMIN)).toBe(expected);
  });

  it.each([
    'https://admin.zerocast.dev',
    'https://admin.zerocast.dev/',
    'https://admin.zerocast.dev/fila',
    'https://admin.zerocast.dev/fila/abc-123?x=1',
    'https://admin.zerocast.dev?x=1',
    'https://admin.zerocast.dev#topo',
  ])('aceita o admin %s', (input) => {
    expect(safeNext(input, ADMIN)).toBe(input);
  });

  it('usa ADMIN_URL como padrão', () => {
    expect(safeNext('https://admin.zerocast.dev/fila')).toBe('https://admin.zerocast.dev/fila');
  });

  it.each([
    null,
    undefined,
    '',
    'conta',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    '/\t/evil.example',
    '/\n/evil.example',
    '/a\u007fb',
    'https://admin.zerocast.dev.evil.com',
    'https://admin.zerocast.dev@evil.com',
    'https://admin.zerocast.dev\\@evil.com',
    'https://admin.zerocast.dev:8443/',
    'http://admin.zerocast.dev',
    '//admin.zerocast.dev',
    'HTTPS://ADMIN.ZEROCAST.DEV',
    'https://admin.zerocast.dev\t',
    'https://admin.zerocast.dev/\n',
  ])('rejeita %s', (input) => {
    expect(safeNext(input, ADMIN)).toBe('/');
  });
});
