import { hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('verifica a senha correta', async () => {
    const hash = await hashPassword('senha-correta-123');
    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(verifyPassword('senha-correta-123', hash)).resolves.toBe(true);
  });

  it('rejeita a senha errada', async () => {
    const hash = await hashPassword('senha-correta-123');
    await expect(verifyPassword('outra-senha-456', hash)).resolves.toBe(false);
  });

  it('gera hashes diferentes para a mesma senha', async () => {
    expect(await hashPassword('mesma-senha-123')).not.toBe(await hashPassword('mesma-senha-123'));
  });
});
