import {
  GetMetricStatisticsCommand,
  type GetMetricStatisticsCommandInput,
} from '@aws-sdk/client-cloudwatch';
import { ListFunctionsCommand } from '@aws-sdk/client-lambda';
import { ListQueuesCommand } from '@aws-sdk/client-sqs';
import { readFileSync } from 'node:fs';
import { measureAws, type AwsMetricsClients } from './aws-metrics.js';

const fixture = <T>(name: string): T =>
  JSON.parse(
    readFileSync(new URL(`../../test/fixtures/guard/${name}.json`, import.meta.url), 'utf8'),
  ) as T;

const NOW = new Date('2026-12-19T12:34:56Z');

type Page = Record<string, unknown>;

/** Clientes falsos que respondem com as respostas gravadas e registram as chamadas. */
function fakeClients() {
  const functionPages = fixture<Page[]>('lambda-list-functions');
  const queuePages = fixture<Page[]>('sqs-list-queues');
  const statistics = fixture<Record<string, Page>>('cloudwatch-statistics');
  const markers: (string | undefined)[] = [];
  const tokens: (string | undefined)[] = [];
  const metricCalls: GetMetricStatisticsCommandInput[] = [];
  let failMetrics: Error | undefined;

  const clients = {
    lambda: {
      send: async (command: unknown) => {
        if (!(command instanceof ListFunctionsCommand)) throw new Error('comando inesperado');
        markers.push(command.input.Marker);
        return command.input.Marker === 'pagina-2' ? functionPages[1] : functionPages[0];
      },
    },
    sqs: {
      send: async (command: unknown) => {
        if (!(command instanceof ListQueuesCommand)) throw new Error('comando inesperado');
        tokens.push(command.input.NextToken);
        return command.input.NextToken === 'pagina-2' ? queuePages[1] : queuePages[0];
      },
    },
    cloudwatch: {
      send: async (command: unknown) => {
        if (!(command instanceof GetMetricStatisticsCommand)) throw new Error('comando inesperado');
        if (failMetrics) throw failMetrics;
        const input = command.input;
        metricCalls.push(input);
        const key = `${input.Dimensions?.[0]?.Value}/${input.MetricName}`;
        return statistics[key] ?? { Label: input.MetricName, Datapoints: [] };
      },
    },
  } as unknown as AwsMetricsClients;

  return {
    clients,
    markers,
    tokens,
    metricCalls,
    fail: (error: Error) => (failMetrics = error),
  };
}

describe('measureAws', () => {
  it('todas as funções da região (paginadas), com memória, invocações e duração somadas', async () => {
    const fake = fakeClients();
    const usage = await measureAws(fake.clients, NOW);

    expect(fake.markers).toEqual([undefined, 'pagina-2']);
    expect(usage.functions).toEqual([
      { name: 'zerocast-worker', memoryMb: 2048, invocations: 48, durationMsSum: 1_800_000 },
      { name: 'zerocast-api', memoryMb: 512, invocations: 1200, durationMsSum: 96_000 },
      { name: 'outro-projeto', memoryMb: 128, invocations: 0, durationMsSum: 0 },
    ]);
  });

  it('todas as filas (paginadas): enviadas + recebidas + apagadas + recebimentos vazios', async () => {
    const fake = fakeClients();
    const usage = await measureAws(fake.clients, NOW);

    expect(fake.tokens).toEqual([undefined, 'pagina-2']);
    expect(usage.sqsRequests).toBe(30 + 31 + 30 + 25_000 + 4_000 + 9);
  });

  it('só GetMetricStatistics: Sum diário do 1º dia do mês UTC até agora', async () => {
    const fake = fakeClients();
    await measureAws(fake.clients, NOW);

    const lambda = fake.metricCalls.filter((c) => c.Namespace === 'AWS/Lambda');
    const sqs = fake.metricCalls.filter((c) => c.Namespace === 'AWS/SQS');
    expect(lambda).toHaveLength(3 * 2);
    expect(sqs).toHaveLength(2 * 4);
    expect(new Set(lambda.map((c) => c.MetricName))).toEqual(new Set(['Invocations', 'Duration']));
    expect(new Set(sqs.map((c) => c.MetricName))).toEqual(
      new Set([
        'NumberOfMessagesSent',
        'NumberOfMessagesReceived',
        'NumberOfMessagesDeleted',
        'NumberOfEmptyReceives',
      ]),
    );
    expect(lambda[0]).toMatchObject({
      Dimensions: [{ Name: 'FunctionName', Value: 'zerocast-worker' }],
      StartTime: new Date('2026-12-01T00:00:00Z'),
      EndTime: NOW,
      Period: 86_400,
      Statistics: ['Sum'],
    });
    expect(sqs[0]).toMatchObject({
      Dimensions: [{ Name: 'QueueName', Value: 'zerocast-emails' }],
      Period: 86_400,
      Statistics: ['Sum'],
    });
  });

  it('erro da AWS propaga (a guard conta como medição falha)', async () => {
    const fake = fakeClients();
    fake.fail(new Error('Throttling'));
    await expect(measureAws(fake.clients, NOW)).rejects.toThrow('Throttling');
  });
});
