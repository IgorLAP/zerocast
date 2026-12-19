import { loadConfig, parseConfig } from './config.js';

const ENV = {
  DATABASE_URL: 'postgres://x',
  R2_ACCOUNT_ID: 'conta',
  R2_ACCESS_KEY_ID: 'id',
  R2_SECRET_ACCESS_KEY: 'segredo',
  R2_BUCKET: 'bucket',
};

describe('parseConfig', () => {
  it('lê as variáveis, com o FFmpeg da layer por padrão', () => {
    expect(parseConfig(ENV)).toEqual({
      databaseUrl: 'postgres://x',
      r2: { accountId: 'conta', accessKeyId: 'id', secretAccessKey: 'segredo', bucket: 'bucket' },
      ffmpegPath: '/opt/bin/ffmpeg',
      ffprobePath: '/opt/bin/ffprobe',
    });
  });

  it('aceita outros caminhos para o FFmpeg', () => {
    const config = parseConfig({ ...ENV, FFMPEG_PATH: 'ffmpeg', FFPROBE_PATH: 'ffprobe' });
    expect(config).toMatchObject({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' });
  });

  it('lista as variáveis ausentes ou vazias', () => {
    expect(() => parseConfig({ ...ENV, DATABASE_URL: '', R2_BUCKET: undefined })).toThrow(
      'Variáveis de ambiente ausentes: DATABASE_URL, R2_BUCKET',
    );
  });
});

describe('loadConfig', () => {
  it('sem SSM_PREFIX, usa só o ambiente', async () => {
    const loadSecrets = vi.fn();
    await expect(loadConfig(ENV, loadSecrets)).resolves.toMatchObject({
      databaseUrl: 'postgres://x',
    });
    expect(loadSecrets).not.toHaveBeenCalled();
  });

  it('com SSM_PREFIX, os segredos do SSM completam o ambiente', async () => {
    const loadSecrets = vi.fn().mockResolvedValue({
      DATABASE_URL: 'postgres://ssm',
      R2_SECRET_ACCESS_KEY: 'segredo-ssm',
    });
    const env = {
      ...ENV,
      DATABASE_URL: undefined,
      R2_SECRET_ACCESS_KEY: undefined,
      SSM_PREFIX: '/zerocast/worker/',
    };
    const config = await loadConfig(env, loadSecrets);
    expect(loadSecrets).toHaveBeenCalledWith('/zerocast/worker/');
    expect(config.databaseUrl).toBe('postgres://ssm');
    expect(config.r2.secretAccessKey).toBe('segredo-ssm');
  });
});
