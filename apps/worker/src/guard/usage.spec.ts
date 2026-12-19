import { computeUsage, FREE_LIMITS, metricSource, monthStart } from './usage.js';

const GIB = 2 ** 30;

describe('computeUsage', () => {
  const usage = computeUsage({
    functions: [
      { memoryMb: 1024, invocations: 10, durationMsSum: 2_000 },
      { memoryMb: 512, invocations: 5, durationMsSum: 4_000 },
      { memoryMb: 2048, invocations: 0, durationMsSum: 0 },
    ],
    sqsRequests: 1234,
    r2: { storageBytes: 5 * GIB, classA: 700, classB: 9_000 },
  });
  const value = (metric: keyof typeof FREE_LIMITS) => usage.find((u) => u.metric === metric);

  it('soma as requisições de todas as funções', () => {
    expect(value('lambdaRequests')).toEqual({
      metric: 'lambdaRequests',
      value: 15,
      limit: 1_000_000,
    });
  });

  it('GB-s = Σ duração em s × memória em GB, por função', () => {
    // 2 s × 1 GB + 4 s × 0,5 GB
    expect(value('lambdaGbSeconds')).toEqual({
      metric: 'lambdaGbSeconds',
      value: 4,
      limit: 400_000,
    });
  });

  it('SQS e R2 (armazenamento em GB de 2^30 bytes, classes A e B) contra as cotas', () => {
    expect(value('sqsRequests')).toEqual({ metric: 'sqsRequests', value: 1234, limit: 1_000_000 });
    expect(value('r2StorageGb')).toEqual({ metric: 'r2StorageGb', value: 5, limit: 10 });
    expect(value('r2ClassA')).toEqual({ metric: 'r2ClassA', value: 700, limit: 1_000_000 });
    expect(value('r2ClassB')).toEqual({ metric: 'r2ClassB', value: 9_000, limit: 10_000_000 });
  });

  it('uma linha por cota, na ordem de FREE_LIMITS', () => {
    expect(usage.map((u) => u.metric)).toEqual(Object.keys(FREE_LIMITS));
  });

  it('conta sem nenhuma função medida → zero', () => {
    const empty = computeUsage({
      functions: [],
      sqsRequests: 0,
      r2: { storageBytes: 0, classA: 0, classB: 0 },
    });
    expect(empty.every((u) => u.value === 0)).toBe(true);
  });
});

describe('monthStart', () => {
  it('1º dia do mês, 00:00 UTC', () => {
    expect(monthStart(new Date('2026-12-19T12:34:56Z'))).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(monthStart(new Date('2027-01-01T00:00:00Z'))).toEqual(new Date('2027-01-01T00:00:00Z'));
  });
});

describe('metricSource', () => {
  it('Lambda e SQS vêm da AWS; R2 da Cloudflare', () => {
    expect(metricSource('lambdaRequests')).toBe('aws');
    expect(metricSource('lambdaGbSeconds')).toBe('aws');
    expect(metricSource('sqsRequests')).toBe('aws');
    expect(metricSource('r2StorageGb')).toBe('cloudflare');
    expect(metricSource('r2ClassA')).toBe('cloudflare');
    expect(metricSource('r2ClassB')).toBe('cloudflare');
  });
});
