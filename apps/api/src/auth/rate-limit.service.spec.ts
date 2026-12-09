import { HttpException } from '@nestjs/common';
import { resetDb } from '../../test/setup-db.js';
import { createDatabase, type DatabaseHandle } from '../db/create-database.js';
import { rateLimits } from '../db/schema.js';
import { testEnv } from '../testing/test-env.js';
import { RateLimitService } from './rate-limit.service.js';

describe('RateLimitService', () => {
  let handle: DatabaseHandle;
  let service: RateLimitService;

  beforeAll(() => {
    handle = createDatabase(testEnv());
  });
  afterAll(async () => {
    await handle.pool.end();
  });
  beforeEach(async () => {
    await resetDb(handle.db);
    service = new RateLimitService(handle.db);
  });

  it('a tentativa acima do limite lança 429 rate_limited', async () => {
    await service.hit('k', 2, 60);
    await service.hit('k', 2, 60);
    const error = await service.hit('k', 2, 60).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toEqual({
      code: 'rate_limited',
      message: 'Muitas tentativas. Aguarde alguns minutos.',
    });
  });

  it('chave diferente não é afetada', async () => {
    await service.hit('k', 1, 60);
    await expect(service.hit('outra', 1, 60)).resolves.toBeUndefined();
  });

  it('window_start é alinhado ao múltiplo da janela', async () => {
    await service.hit('k', 5, 900);
    const [row] = await handle.db.select().from(rateLimits);
    expect(row!.windowStart.getTime() % 900_000).toBe(0);
    expect(row!.count).toBe(1);
  });
});
