import { USAGE_METRICS, type UsageMetricName } from '@zerocast/contracts';

/** Cotas mensais gratuitas vigiadas pela guard (conta AWS inteira na região + conta Cloudflare). */
export const FREE_LIMITS = {
  lambdaRequests: 1_000_000,
  lambdaGbSeconds: 400_000,
  sqsRequests: 1_000_000,
  r2StorageGb: 10,
  r2ClassA: 1_000_000,
  r2ClassB: 10_000_000,
} as const satisfies Record<UsageMetricName, number>;

export type Metric = UsageMetricName;

export interface UsageMetric {
  metric: Metric;
  value: number;
  limit: number;
}

export interface FunctionUsage {
  memoryMb: number;
  invocations: number;
  durationMsSum: number;
}

export interface R2Usage {
  storageBytes: number;
  classA: number;
  classB: number;
}

export interface UsageInput {
  functions: FunctionUsage[];
  sqsRequests: number;
  r2: R2Usage;
}

export type MeasureOutcome = { ok: true; usage: UsageMetric[] } | { ok: false; error: string };

/** O R2 cobra o GB como 2^30 bytes. */
const BYTES_PER_GB = 2 ** 30;

/** Consumo do mês contra cada cota, na ordem de `USAGE_METRICS`. */
export function computeUsage(input: UsageInput): UsageMetric[] {
  const values: Record<Metric, number> = {
    lambdaRequests: sum(input.functions.map((f) => f.invocations)),
    lambdaGbSeconds: sum(
      input.functions.map((f) => (f.durationMsSum / 1000) * (f.memoryMb / 1024)),
    ),
    sqsRequests: input.sqsRequests,
    r2StorageGb: input.r2.storageBytes / BYTES_PER_GB,
    r2ClassA: input.r2.classA,
    r2ClassB: input.r2.classB,
  };
  return USAGE_METRICS.map((metric) => ({
    metric,
    value: values[metric],
    limit: FREE_LIMITS[metric],
  }));
}

/** 1º dia do mês corrente, 00:00 UTC: as cotas gratuitas são mensais. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** De onde vem a métrica, para o snapshot. */
export function metricSource(metric: Metric): 'aws' | 'cloudflare' {
  return metric.startsWith('r2') ? 'cloudflare' : 'aws';
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
