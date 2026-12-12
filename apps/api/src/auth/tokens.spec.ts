import { generateToken, hashToken } from './tokens.js';

describe('tokens', () => {
  it('gera token base64url de 32 bytes e o hash SHA-256 correspondente', () => {
    const { token, hash } = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hash);
  });

  it('gera tokens distintos', () => {
    expect(generateToken().token).not.toBe(generateToken().token);
  });

  it('hashToken é determinístico', () => {
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
