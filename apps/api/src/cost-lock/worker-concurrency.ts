import { PutFunctionConcurrencyCommand, type LambdaClient } from '@aws-sdk/client-lambda';

export const WORKER_CONCURRENCY = Symbol('WORKER_CONCURRENCY');

/** Ajusta a concorrência reservada do worker: 0 trava o pipeline, N o libera. */
export interface WorkerConcurrency {
  set(value: number): Promise<void>;
}

export class AwsWorkerConcurrency implements WorkerConcurrency {
  constructor(
    private readonly client: LambdaClient,
    private readonly functionName: string,
  ) {}

  async set(value: number): Promise<void> {
    await this.client.send(
      new PutFunctionConcurrencyCommand({
        FunctionName: this.functionName,
        ReservedConcurrentExecutions: value,
      }),
    );
  }
}

/** Dev/teste: registra os valores; `failWith` faz as chamadas rejeitarem. */
export class FakeWorkerConcurrency implements WorkerConcurrency {
  readonly calls: number[] = [];
  failWith: Error | null = null;

  async set(value: number): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.calls.push(value);
  }
}
