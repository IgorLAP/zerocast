import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createApp = vi.fn();
const loadSecretsFromSsm = vi.fn();

vi.mock('./create-app.js', () => ({ createApp }));
vi.mock('@zerocast/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@zerocast/db')>()),
  loadSecretsFromSsm,
}));

function event(path = '/health'): APIGatewayProxyEventV2 {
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

const context = {} as Context;

async function freshHandler() {
  vi.resetModules();
  return (await import('./lambda.js')).handler;
}

async function realApp() {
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
  const app = await NestFactory.create(M, { logger: false });
  await app.init();
  return app;
}

describe('handler da Lambda', () => {
  beforeEach(() => {
    createApp.mockReset();
    loadSecretsFromSsm.mockReset();
    createApp.mockImplementation(realApp);
    vi.stubEnv('DATABASE_URL', 'postgres://x');
    vi.stubEnv('APP_BASE_URL', 'http://localhost:3000');
    vi.stubEnv('CORS_ORIGINS', 'http://localhost:3000');
    vi.stubEnv('SSM_PREFIX', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // O runtime nodejs24.x recusa na partida (Runtime.CallbackHandlerDeprecated) todo handler
  // que declara 3 ou mais parâmetros, por considerá-lo do estilo callback.
  it('tem no máximo 2 parâmetros, como exige o runtime Node.js 24', async () => {
    const handler = await freshHandler();
    expect(handler.length).toBeLessThan(3);
  });

  it('inicializa o app uma só vez mesmo com invocações concorrentes', async () => {
    const handler = await freshHandler();
    const [a, b] = await Promise.all([handler(event(), context), handler(event(), context)]);
    expect(a).toMatchObject({ statusCode: 200 });
    expect(b).toMatchObject({ statusCode: 200 });
    expect(createApp).toHaveBeenCalledTimes(1);
    expect(loadSecretsFromSsm).not.toHaveBeenCalled();
  });

  it('carrega os segredos do SSM quando SSM_PREFIX existe', async () => {
    vi.stubEnv('SSM_PREFIX', '/zerocast/api/');
    vi.stubEnv('DATABASE_URL', '');
    loadSecretsFromSsm.mockResolvedValue({ DATABASE_URL: 'postgres://ssm' });
    const handler = await freshHandler();
    await handler(event(), context);
    expect(loadSecretsFromSsm).toHaveBeenCalledWith('/zerocast/api/');
    expect(process.env.DATABASE_URL).toBe('postgres://ssm');
  });

  it('tenta inicializar de novo depois de uma falha na partida', async () => {
    createApp.mockRejectedValueOnce(new Error('banco fora do ar'));
    const handler = await freshHandler();
    await expect(handler(event(), context)).rejects.toThrow('banco fora do ar');
    await expect(handler(event(), context)).resolves.toMatchObject({ statusCode: 200 });
    expect(createApp).toHaveBeenCalledTimes(2);
  });

  it('não reinicializa quando o erro vem da requisição', async () => {
    const handler = await freshHandler();
    await handler(event(), context);
    await expect(handler(null as never, context)).rejects.toThrow();
    await expect(handler(event(), context)).resolves.toMatchObject({ statusCode: 200 });
    expect(createApp).toHaveBeenCalledTimes(1);
  });
});
