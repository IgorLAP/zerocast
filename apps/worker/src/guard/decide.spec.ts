import { decide } from './decide.js';
import { FREE_LIMITS, type UsageMetric } from './usage.js';

/** Todas as cotas zeradas, menos as indicadas (em fração do limite). */
function usageAt(fractions: Partial<Record<keyof typeof FREE_LIMITS, number>>): UsageMetric[] {
  return (Object.keys(FREE_LIMITS) as (keyof typeof FREE_LIMITS)[]).map((metric) => ({
    metric,
    value: (fractions[metric] ?? 0) * FREE_LIMITS[metric],
    limit: FREE_LIMITS[metric],
  }));
}

const UNLOCKED = { locked: false, consecutiveFailures: 0 };

describe('decide', () => {
  it('79% não trava', () => {
    expect(decide(UNLOCKED, { ok: true, usage: usageAt({ r2ClassA: 0.79 }) })).toEqual({
      lock: false,
      reason: null,
      consecutiveFailures: 0,
    });
  });

  it('80% trava, com a métrica e a porcentagem no motivo', () => {
    expect(decide(UNLOCKED, { ok: true, usage: usageAt({ lambdaGbSeconds: 0.8 }) })).toEqual({
      lock: true,
      reason: 'lambdaGbSeconds em 80% da cota',
      consecutiveFailures: 0,
    });
  });

  it('com várias acima de 80%, o motivo cita a mais alta', () => {
    const outcome = {
      ok: true as const,
      usage: usageAt({ sqsRequests: 0.85, r2StorageGb: 0.937 }),
    };
    expect(decide(UNLOCKED, outcome).reason).toBe('r2StorageGb em 93% da cota');
  });

  it('medição ok zera o contador de falhas', () => {
    const state = { locked: false, consecutiveFailures: 2 };
    expect(decide(state, { ok: true, usage: usageAt({}) }).consecutiveFailures).toBe(0);
  });

  it('erros contam; o 3º seguido trava com "medição indisponível"', () => {
    const error = { ok: false as const, error: 'timeout' };
    expect(decide({ locked: false, consecutiveFailures: 0 }, error)).toEqual({
      lock: false,
      reason: null,
      consecutiveFailures: 1,
    });
    expect(decide({ locked: false, consecutiveFailures: 1 }, error).lock).toBe(false);
    expect(decide({ locked: false, consecutiveFailures: 2 }, error)).toEqual({
      lock: true,
      reason: 'medição indisponível',
      consecutiveFailures: 3,
    });
  });

  it('travado continua travado com a medição abaixo de 80% (liberação só manual)', () => {
    const state = { locked: true, consecutiveFailures: 0 };
    expect(decide(state, { ok: true, usage: usageAt({}) })).toEqual({
      lock: true,
      reason: null,
      consecutiveFailures: 0,
    });
  });

  it('travado e com erro continua travado', () => {
    const state = { locked: true, consecutiveFailures: 0 };
    expect(decide(state, { ok: false, error: 'x' })).toMatchObject({
      lock: true,
      consecutiveFailures: 1,
    });
  });
});
