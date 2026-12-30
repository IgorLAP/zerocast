import { maskEmail } from './mask-email.js';

describe('maskEmail', () => {
  it.each([
    ['rafael@gmail.com', 'r*****@gmail.com'],
    ['a@x.co', 'a*****@x.co'],
    ['Joao.Silva+tag@sub.dominio.com.br', 'J*****@sub.dominio.com.br'],
    ['semarroba', '*****'],
  ])('%s → %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
