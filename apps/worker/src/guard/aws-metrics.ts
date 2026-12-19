import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch';
import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';
import { ListQueuesCommand, SQSClient } from '@aws-sdk/client-sqs';
import { monthStart, type FunctionUsage } from './usage.js';

export interface AwsMetricsClients {
  lambda: Pick<LambdaClient, 'send'>;
  cloudwatch: Pick<CloudWatchClient, 'send'>;
  sqs: Pick<SQSClient, 'send'>;
}

export interface AwsUsage {
  functions: (FunctionUsage & { name: string })[];
  sqsRequests: number;
}

const DAY_S = 86_400;
/** Toda chamada de API ao SQS conta na cota; recebimentos vazios (long polling) também. */
const SQS_METRICS = [
  'NumberOfMessagesSent',
  'NumberOfMessagesReceived',
  'NumberOfMessagesDeleted',
  'NumberOfEmptyReceives',
] as const;

/**
 * Consumo do mês de todas as funções Lambda e filas SQS da região (não só as do zerocast: a cota
 * é da conta). Só `GetMetricStatistics`, que entra na cota gratuita do CloudWatch (`GetMetricData`
 * não entra). Qualquer erro propaga: a guard conta como medição falha.
 */
export async function measureAws(clients: AwsMetricsClients, now: Date): Promise<AwsUsage> {
  const start = monthStart(now);
  const metricSum = async (
    namespace: string,
    metricName: string,
    dimension: { Name: string; Value: string },
  ): Promise<number> => {
    const { Datapoints = [] } = await clients.cloudwatch.send(
      new GetMetricStatisticsCommand({
        Namespace: namespace,
        MetricName: metricName,
        Dimensions: [dimension],
        StartTime: start,
        EndTime: now,
        Period: DAY_S,
        Statistics: ['Sum'],
      }),
    );
    return Datapoints.reduce((total, point) => total + (point.Sum ?? 0), 0);
  };

  const [functions, queues] = await Promise.all([
    listFunctions(clients.lambda),
    listQueueNames(clients.sqs),
  ]);

  const [functionUsage, queueRequests] = await Promise.all([
    Promise.all(
      functions.map(async ({ name, memoryMb }) => {
        const dimension = { Name: 'FunctionName', Value: name };
        const [invocations, durationMsSum] = await Promise.all([
          metricSum('AWS/Lambda', 'Invocations', dimension),
          metricSum('AWS/Lambda', 'Duration', dimension),
        ]);
        return { name, memoryMb, invocations, durationMsSum };
      }),
    ),
    Promise.all(
      queues.flatMap((queue) =>
        SQS_METRICS.map((metric) =>
          metricSum('AWS/SQS', metric, { Name: 'QueueName', Value: queue }),
        ),
      ),
    ),
  ]);

  return {
    functions: functionUsage,
    sqsRequests: queueRequests.reduce((a, b) => a + b, 0),
  };
}

async function listFunctions(
  lambda: AwsMetricsClients['lambda'],
): Promise<{ name: string; memoryMb: number }[]> {
  const functions: { name: string; memoryMb: number }[] = [];
  let marker: string | undefined;
  do {
    const page = await lambda.send(new ListFunctionsCommand({ Marker: marker }));
    for (const fn of page.Functions ?? []) {
      // 128 MB é o mínimo e o padrão da Lambda.
      if (fn.FunctionName)
        functions.push({ name: fn.FunctionName, memoryMb: fn.MemorySize ?? 128 });
    }
    marker = page.NextMarker;
  } while (marker);
  return functions;
}

async function listQueueNames(sqs: AwsMetricsClients['sqs']): Promise<string[]> {
  const names: string[] = [];
  let token: string | undefined;
  do {
    const page = await sqs.send(new ListQueuesCommand({ MaxResults: 1000, NextToken: token }));
    for (const url of page.QueueUrls ?? []) names.push(url.slice(url.lastIndexOf('/') + 1));
    token = page.NextToken;
  } while (token);
  return names;
}
