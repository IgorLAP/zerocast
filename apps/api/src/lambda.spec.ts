import { beforeEach, describe, expect, it, vi } from 'vitest';

const listen = vi.fn();
const createApp = vi.fn();
const loadSecretsFromSsm = vi.fn();

vi.mock('./create-app.js', () => ({ createApp }));
vi.mock('./config/ssm.js', () => ({ loadSecretsFromSsm }));

function event(path = '/health') {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers: { 'x-origin-secret': 'segredo', host: 'api.zerocast.dev' },
    requestContext: {
      accountId: '1',
      apiId: 'x',
      domainName: 'x.lambda-url.sa-east-1.on.aws',
      domainPrefix: 'x',
      http: { method: 'GET', path, protocol: 'HTTP/1.1', sourceIp: '1.1.1.1', userAgent: 't' },
      requestId: 'r',
      routeKey: '$default',
      stage: '$default',
      time: '',
      timeEpoch: 0,
    },
    isBase64Encoded: false,
  };
}

async function freshHandler() {
  vi.resetModules();
  return (await import('./lambda.js')).handler;
}

describe('handler da Lambda', () => {
  beforeEach(async () => {
    createApp.mockReset();
    loadSecretsFromSsm.mockReset();
    listen.mockReset();
    const { Controller, Get, Module } = await import('@nestjs/common');
    const { NestFactory } = await import('@nestjs/core');
    @Controller('health')
    class C {
      @Get() get() {
        return { status: 'ok' };
      }
    }
    @Module({ controllers: [C] })
    class M {}
    createApp.mockImplementation(async () => {
      const app = await NestFactory.create(M, { logger: false });
      await app.init();
      return app;
    });
    process.env.DATABASE_URL = 'postgres://x';
    process.env.APP_BASE_URL = 'http://localhost:3000';
    process.env.CORS_ORIGINS = 'http://localhost:3000';
    delete process.env.SSM_PREFIX;
  });

  it('inicializa o app uma só vez mesmo com invocações concorrentes', async () => {
    const handler = await freshHandler();
    const [a, b] = await Promise.all([
      handler(event() as never, {} as never, () => undefined),
      handler(event() as never, {} as never, () => undefined),
    ]);
    expect(a).toMatchObject({ statusCode: 200 });
    expect(b).toMatchObject({ statusCode: 200 });
    expect(createApp).toHaveBeenCalledTimes(1);
    expect(loadSecretsFromSsm).not.toHaveBeenCalled();
  });

  it('carrega os segredos do SSM quando SSM_PREFIX existe', async () => {
    process.env.SSM_PREFIX = '/zerocast/api/';
    delete process.env.DATABASE_URL;
    loadSecretsFromSsm.mockResolvedValue({ DATABASE_URL: 'postgres://ssm' });
    const handler = await freshHandler();
    await handler(event() as never, {} as never, () => undefined);
    expect(loadSecretsFromSsm).toHaveBeenCalledWith('/zerocast/api/');
    expect(process.env.DATABASE_URL).toBe('postgres://ssm');
  });
});
