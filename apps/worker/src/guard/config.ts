import { loadSecretsFromSsm } from '@zerocast/db';
import { withSsmSecrets, type Env } from '../config.js';

export interface GuardConfig {
  databaseUrl: string;
  cloudflare: { token: string; accountId: string };
  workerFunctionName: string;
  workerTimeoutS: number;
}

const REQUIRED = [
  'DATABASE_URL',
  'CLOUDFLARE_ANALYTICS_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'WORKER_FUNCTION_NAME',
] as const;

/** Timeout da Lambda do worker, base do prazo da varredura de renditions vencidas. */
const DEFAULT_WORKER_TIMEOUT_S = 300;

/** Lê a configuração da guard de `env`; variáveis vazias valem como ausentes. */
export function parseGuardConfig(env: Env): GuardConfig {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }
  const value = (name: (typeof REQUIRED)[number]) => env[name] as string;
  const timeout = env['WORKER_TIMEOUT_S'];
  const workerTimeoutS = timeout ? Number(timeout) : DEFAULT_WORKER_TIMEOUT_S;
  if (!Number.isInteger(workerTimeoutS) || workerTimeoutS <= 0) {
    throw new Error(`WORKER_TIMEOUT_S inválido: ${timeout}`);
  }
  return {
    databaseUrl: value('DATABASE_URL'),
    cloudflare: {
      token: value('CLOUDFLARE_ANALYTICS_TOKEN'),
      accountId: value('CLOUDFLARE_ACCOUNT_ID'),
    },
    workerFunctionName: value('WORKER_FUNCTION_NAME'),
    workerTimeoutS,
  };
}

/** Segredos no SSM sob `SSM_PREFIX` (o caminho próprio da guard, `/zerocast/guard/`); nomes e timeout no ambiente. */
export async function loadGuardConfig(
  env: Env = process.env,
  loadSecrets: (prefix: string) => Promise<Record<string, string>> = loadSecretsFromSsm,
): Promise<GuardConfig> {
  return parseGuardConfig(await withSsmSecrets(env, loadSecrets));
}
