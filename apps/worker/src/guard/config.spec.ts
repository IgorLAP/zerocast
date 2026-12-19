import { loadGuardConfig, parseGuardConfig } from './config.js';

const ENV = {
  DATABASE_URL: 'postgres://x',
  CLOUDFLARE_ANALYTICS_TOKEN: 'tok',
  CLOUDFLARE_ACCOUNT_ID: 'conta',
  WORKER_FUNCTION_NAME: 'zerocast-worker',
};

describe('parseGuardConfig', () => {
  it('lê as variáveis, com o timeout do worker em 300 s por padrão', () => {
    expect(parseGuardConfig(ENV)).toEqual({
      databaseUrl: 'postgres://x',
      cloudflare: { token: 'tok', accountId: 'conta' },
      workerFunctionName: 'zerocast-worker',
      workerTimeoutS: 300,
    });
  });

  it('aceita outro timeout do worker', () => {
    expect(parseGuardConfig({ ...ENV, WORKER_TIMEOUT_S: '600' }).workerTimeoutS).toBe(600);
  });

  it('recusa timeout que não é inteiro positivo', () => {
    for (const value of ['0', '-5', '1.5', 'abc']) {
      expect(() => parseGuardConfig({ ...ENV, WORKER_TIMEOUT_S: value })).toThrow(
        `WORKER_TIMEOUT_S inválido: ${value}`,
      );
    }
  });

  it('lista as variáveis ausentes ou vazias', () => {
    expect(() =>
      parseGuardConfig({ ...ENV, CLOUDFLARE_ACCOUNT_ID: '', WORKER_FUNCTION_NAME: undefined }),
    ).toThrow('Variáveis de ambiente ausentes: CLOUDFLARE_ACCOUNT_ID, WORKER_FUNCTION_NAME');
  });
});

describe('loadGuardConfig', () => {
  it('com SSM_PREFIX, os segredos do SSM completam o ambiente', async () => {
    const loadSecrets = vi.fn().mockResolvedValue({
      DATABASE_URL: 'postgres://ssm',
      CLOUDFLARE_ANALYTICS_TOKEN: 'tok-ssm',
    });
    const env = { ...ENV, CLOUDFLARE_ANALYTICS_TOKEN: undefined, SSM_PREFIX: '/zerocast/worker/' };
    await expect(loadGuardConfig(env, loadSecrets)).resolves.toMatchObject({
      databaseUrl: 'postgres://ssm',
      cloudflare: { token: 'tok-ssm' },
    });
    expect(loadSecrets).toHaveBeenCalledWith('/zerocast/worker/');
  });
});
