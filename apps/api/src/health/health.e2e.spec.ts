import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../create-app.js';
import { testEnv } from '../testing/test-env.js';

describe('GET /health', () => {
  let app: INestApplication;
  afterEach(async () => {
    await app.close();
  });

  it('responde 403 sem o cabeçalho de origem quando há segredo', async () => {
    app = await createApp(testEnv({ originSecret: 's3cr3t' }));
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
  });

  it('responde 403 com segredo errado', async () => {
    app = await createApp(testEnv({ originSecret: 's3cr3t' }));
    const res = await request(app.getHttpServer()).get('/health').set('x-origin-secret', 'nope');
    expect(res.status).toBe(403);
  });

  it('responde 200 com o segredo correto', async () => {
    app = await createApp(testEnv({ originSecret: 's3cr3t' }));
    const res = await request(app.getHttpServer()).get('/health').set('x-origin-secret', 's3cr3t');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('responde 200 sem segredo configurado', async () => {
    app = await createApp(testEnv());
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
  });
});
