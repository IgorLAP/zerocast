import type { LambdaClient } from '@aws-sdk/client-lambda';
import { describe, expect, it, vi } from 'vitest';
import { AwsWorkerInvoker } from './worker-invoker.js';

const decode = (payload: Uint8Array) => JSON.parse(new TextDecoder().decode(payload)) as unknown;

describe('AwsWorkerInvoker', () => {
  it('convert → invocação assíncrona com { runId, rendition }', async () => {
    const send = vi.fn().mockResolvedValue({ StatusCode: 202 });
    const invoker = new AwsWorkerInvoker({ send } as unknown as LambdaClient, 'zerocast-worker');
    await invoker.convert('run-1', '720p');
    const input = send.mock.calls[0]![0].input;
    expect(input).toMatchObject({ FunctionName: 'zerocast-worker', InvocationType: 'Event' });
    expect(decode(input.Payload)).toEqual({ runId: 'run-1', rendition: '720p' });
  });

  it('assemble → invocação assíncrona com { runId, action: "assemble" }', async () => {
    const send = vi.fn().mockResolvedValue({ StatusCode: 202 });
    const invoker = new AwsWorkerInvoker({ send } as unknown as LambdaClient, 'zerocast-worker');
    await invoker.assemble('run-1');
    const input = send.mock.calls[0]![0].input;
    expect(input).toMatchObject({ FunctionName: 'zerocast-worker', InvocationType: 'Event' });
    expect(decode(input.Payload)).toEqual({ runId: 'run-1', action: 'assemble' });
  });

  it('erro do envio sobe para quem chamou', async () => {
    const send = vi.fn().mockRejectedValue(new Error('throttled'));
    const invoker = new AwsWorkerInvoker({ send } as unknown as LambdaClient, 'zerocast-worker');
    await expect(invoker.convert('run-1', '360p')).rejects.toThrow('throttled');
  });
});
