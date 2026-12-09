import { argon2Verify, argon2id } from 'hash-wasm';
import { randomBytes } from 'node:crypto';

/** Hash argon2id codificado (memória 19456 KiB, 2 iterações, paralelismo 1, sal de 16 bytes). */
export function hashPassword(plain: string): Promise<string> {
  return argon2id({
    password: plain,
    salt: randomBytes(16),
    memorySize: 19456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });
}

export function verifyPassword(plain: string, encoded: string): Promise<boolean> {
  return argon2Verify({ password: plain, hash: encoded });
}
