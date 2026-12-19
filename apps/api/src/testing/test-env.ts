import { TEST_DATABASE_URL } from '../../test/setup-db.js';
import type { Env } from '../config/env.js';

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    nodeEnv: 'test',
    port: 0,
    databaseUrl: TEST_DATABASE_URL,
    appBaseUrl: 'http://localhost:3000',
    corsOrigins: ['http://localhost:3000'],
    cookieSecure: false,
    mailer: 'log',
    mailFrom: 'zerocast <no-reply@zerocast.dev>',
    workerInvoker: 'fake',
    workerTimeoutS: 300,
    workerReservedConcurrency: 8,
    fakeWorkerAutocomplete: false,
    ...overrides,
  };
}
