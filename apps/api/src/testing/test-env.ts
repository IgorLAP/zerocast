import type { Env } from '../config/env.js';

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    nodeEnv: 'test',
    port: 0,
    databaseUrl: 'postgres://zerocast:zerocast@localhost:5432/zerocast',
    appBaseUrl: 'http://localhost:3000',
    corsOrigins: ['http://localhost:3000'],
    cookieSecure: false,
    mailer: 'log',
    mailFrom: 'zerocast <no-reply@zerocast.dev>',
    ...overrides,
  };
}
