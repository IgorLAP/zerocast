import { CloudWatchClient } from '@aws-sdk/client-cloudwatch';
import { LambdaClient } from '@aws-sdk/client-lambda';
import { SQSClient } from '@aws-sdk/client-sqs';
import { costLock } from '@zerocast/db';
import { eq } from 'drizzle-orm';
import { connectDatabase, initOnce } from '../bootstrap.js';
import { applyDecision, type ApplyDeps, type ApplyResult } from './apply.js';
import { measureAws } from './aws-metrics.js';
import { measureCloudflare } from './cloudflare-metrics.js';
import { loadGuardConfig } from './config.js';
import { decide } from './decide.js';
import { computeUsage, type MeasureOutcome, type UsageInput } from './usage.js';
import { createWorkerControl } from './worker-control.js';

export interface GuardDeps extends ApplyDeps {
  /** Consumo do mês na AWS e na Cloudflare; qualquer erro conta como uma medição falha. */
  measure(): Promise<UsageInput>;
}

/**
 * Handler fino da execução de hora em hora: lê a trava, mede, decide e aplica. A medição que
 * falha não lança (conta para a falha fechada); erros do banco ou da Lambda do worker lançam,
 * para a execução constar como falha.
 */
export function createGuardHandler(getDeps: () => Promise<GuardDeps>) {
  return async (): Promise<ApplyResult> => {
    const deps = await getDeps();
    const [state] = await deps.db
      .select({ locked: costLock.locked, consecutiveFailures: costLock.consecutiveFailures })
      .from(costLock)
      .where(eq(costLock.id, 1));
    if (!state) throw new Error('Linha da trava de custo (cost_lock id = 1) não encontrada');

    let outcome: MeasureOutcome;
    try {
      outcome = { ok: true, usage: computeUsage(await deps.measure()) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Medição de consumo falhou: ${message}`);
      outcome = { ok: false, error: message };
    }

    const decision = decide(state, outcome);
    const result = await applyDecision(deps, outcome, decision);
    console.log(JSON.stringify({ outcome, decision, result }));
    return result;
  };
}

async function bootstrap(): Promise<GuardDeps> {
  const config = await loadGuardConfig();
  // Região da própria Lambda (AWS_REGION), para as métricas e para o worker.
  const lambda = new LambdaClient({});
  const aws = { lambda, cloudwatch: new CloudWatchClient({}), sqs: new SQSClient({}) };
  const cloudflare = { fetch, ...config.cloudflare };
  return {
    db: connectDatabase(config.databaseUrl),
    worker: createWorkerControl(lambda, config.workerFunctionName),
    workerTimeoutS: config.workerTimeoutS,
    now: () => new Date(),
    async measure() {
      const now = new Date();
      const [usage, r2] = await Promise.all([
        measureAws(aws, now),
        measureCloudflare(cloudflare, now),
      ]);
      return { functions: usage.functions, sqsRequests: usage.sqsRequests, r2 };
    },
  };
}

export const handler = createGuardHandler(initOnce(bootstrap));
