import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

describe('safeNext', () => {
  it.each([
    ['/conta', '/conta'],
    ['/filmes/sintel?a=1', '/filmes/sintel?a=1'],
  ])('aceita caminho interno %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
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
  ])('rejeita %s', (input) => {
    expect(safeNext(input)).toBe('/');
  });
});
