import { InvokeCommand, LambdaClient, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda';

/** O que a guard faz na Lambda do worker. */
export interface WorkerControl {
  /** Concorrência reservada 0: nenhuma conversão roda enquanto a trava estiver ativa. */
  block(): Promise<void>;
  /** Dispara a montagem do master, como a API faz (invocação assíncrona). */
  assemble(runId: string): Promise<void>;
}

export function createWorkerControl(
  client: Pick<LambdaClient, 'send'>,
  functionName: string,
): WorkerControl {
  const encoder = new TextEncoder();
  return {
    async block() {
      await client.send(
        new PutFunctionConcurrencyCommand({
          FunctionName: functionName,
          ReservedConcurrentExecutions: 0,
        }),
      );
    },
    async assemble(runId) {
      await client.send(
        new InvokeCommand({
          FunctionName: functionName,
          InvocationType: 'Event',
          Payload: encoder.encode(JSON.stringify({ runId, action: 'assemble' })),
        }),
      );
    },
  };
}
