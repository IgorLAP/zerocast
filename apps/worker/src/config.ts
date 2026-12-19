import { loadSecretsFromSsm } from '@zerocast/db';

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export interface WorkerConfig {
  databaseUrl: string;
  r2: R2Config;
  ffmpegPath: string;
  ffprobePath: string;
}

export type Env = Record<string, string | undefined>;

const REQUIRED = [
  'DATABASE_URL',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
] as const;

/** Lê a configuração de `env`; variáveis vazias valem como ausentes. FFmpeg da layer por padrão. */
export function parseConfig(env: Env): WorkerConfig {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }
  const value = (name: (typeof REQUIRED)[number]) => env[name] as string;
  return {
    databaseUrl: value('DATABASE_URL'),
    r2: {
      accountId: value('R2_ACCOUNT_ID'),
      accessKeyId: value('R2_ACCESS_KEY_ID'),
      secretAccessKey: value('R2_SECRET_ACCESS_KEY'),
      bucket: value('R2_BUCKET'),
    },
    ffmpegPath: env['FFMPEG_PATH'] || '/opt/bin/ffmpeg',
    ffprobePath: env['FFPROBE_PATH'] || '/opt/bin/ffprobe',
  };
}

/** Com `SSM_PREFIX`, os parâmetros do SSM sob o prefixo completam (e sobrepõem) o ambiente. */
export async function withSsmSecrets(
  env: Env,
  loadSecrets: (prefix: string) => Promise<Record<string, string>>,
): Promise<Env> {
  const prefix = env['SSM_PREFIX'];
  const secrets = prefix ? await loadSecrets(prefix) : {};
  return { ...env, ...secrets };
}

export async function loadConfig(
  env: Env = process.env,
  loadSecrets: (prefix: string) => Promise<Record<string, string>> = loadSecretsFromSsm,
): Promise<WorkerConfig> {
  return parseConfig(await withSsmSecrets(env, loadSecrets));
}
