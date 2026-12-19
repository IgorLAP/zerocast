import { InvokeCommand, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda';
import { createWorkerControl } from './worker-control.js';

function fakeLambda() {
  const sent: unknown[] = [];
  const client = { send: async (command: unknown) => void sent.push(command) };
  return { client: client as unknown as Parameters<typeof createWorkerControl>[0], sent };
}

describe('createWorkerControl', () => {
  it('block: concorrência reservada 0 no worker', async () => {
    const lambda = fakeLambda();
    await createWorkerControl(lambda.client, 'zerocast-worker').block();
    const [command] = lambda.sent;
    expect(command).toBeInstanceOf(PutFunctionConcurrencyCommand);
    expect((command as PutFunctionConcurrencyCommand).input).toEqual({
      FunctionName: 'zerocast-worker',
      ReservedConcurrentExecutions: 0,
    });
  });

  it('assemble: invocação assíncrona com o mesmo evento da API', async () => {
    const lambda = fakeLambda();
    await createWorkerControl(lambda.client, 'zerocast-worker').assemble('run-1');
    const [command] = lambda.sent;
    expect(command).toBeInstanceOf(InvokeCommand);
    const { input } = command as InvokeCommand;
    expect(input).toMatchObject({ FunctionName: 'zerocast-worker', InvocationType: 'Event' });
    expect(JSON.parse(new TextDecoder().decode(input.Payload as Uint8Array))).toEqual({
      runId: 'run-1',
      action: 'assemble',
    });
  });
});
