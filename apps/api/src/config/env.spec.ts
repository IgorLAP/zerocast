import { loadEnv } from './env.js';

const minimal = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  APP_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000, https://zerocast.dev',
};

describe('loadEnv', () => {
  it('aplica padrões e separa as origens CORS', () => {
    const env = loadEnv(minimal);
    expect(env.corsOrigins).toEqual(['http://localhost:3000', 'https://zerocast.dev']);
    expect(env.cookieSecure).toBe(true);
    expect(env.port).toBe(3333);
    expect(env.nodeEnv).toBe('development');
    expect(env.mailer).toBe('log');
    expect(env.originSecret).toBeUndefined();
  });

  it('interpreta valores explícitos e trata vazio como ausente', () => {
    const env = loadEnv({
      ...minimal,
      API_PORT: '4000',
      COOKIE_SECURE: 'false',
      COOKIE_DOMAIN: '',
      MAILER: 'file',
      MAIL_OUTBOX_FILE: 'out.log',
    });
    expect(env.port).toBe(4000);
    expect(env.cookieSecure).toBe(false);
    expect(env.cookieDomain).toBeUndefined();
    expect(env.mailOutboxFile).toBe('out.log');
  });

  it('exige ORIGIN_SECRET em produção', () => {
    expect(() => loadEnv({ ...minimal, NODE_ENV: 'production' })).toThrow(/ORIGIN_SECRET/);
    expect(loadEnv({ ...minimal, NODE_ENV: 'production', ORIGIN_SECRET: 'x' }).originSecret).toBe(
      'x',
    );
  });

  it('remove barras finais das origens', () => {
    const env = loadEnv({
      ...minimal,
      CORS_ORIGINS: 'https://zerocast.dev/, http://localhost:3000//',
    });
    expect(env.corsOrigins).toEqual(['https://zerocast.dev', 'http://localhost:3000']);
  });

  it('rejeita CORS_ORIGINS sem nenhuma origem', () => {
    expect(() => loadEnv({ ...minimal, CORS_ORIGINS: ' , ' })).toThrow(/CORS_ORIGINS/);
  });

  it('exige RESEND_API_KEY com MAILER=resend', () => {
    expect(() => loadEnv({ ...minimal, MAILER: 'resend' })).toThrow(/RESEND_API_KEY/);
  });

  it('exige MAIL_OUTBOX_FILE com MAILER=file', () => {
    expect(() => loadEnv({ ...minimal, MAILER: 'file' })).toThrow(/MAIL_OUTBOX_FILE/);
  });

  it('lista todas as variáveis inválidas de uma vez', () => {
    expect(() => loadEnv({ API_PORT: 'abc' })).toThrow(/API_PORT[\s\S]*DATABASE_URL/);
  });

  it('usa process.env por padrão', () => {
    const keys = Object.keys(minimal) as (keyof typeof minimal)[];
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    Object.assign(process.env, minimal);
    try {
      expect(loadEnv().appBaseUrl).toBe(minimal.APP_BASE_URL);
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });
});
