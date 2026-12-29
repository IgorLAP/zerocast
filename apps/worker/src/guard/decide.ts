import { LOCK_THRESHOLD } from '@zerocast/contracts';
import type { MeasureOutcome } from './usage.js';

/** Fração da cota que dispara a trava. */
const LOCK_AT = LOCK_THRESHOLD;
/** Medições seguidas com erro até a guard travar por precaução (falha fechada). */
const MAX_FAILURES = 3;
const UNAVAILABLE = 'medição indisponível';

export interface LockState {
  locked: boolean;
  consecutiveFailures: number;
}

/**
 * `lock`: a trava deve estar ativa depois desta medição. `reason` só vem quando esta medição
 * dispara a trava (ao chegar a 80% ou na 3ª falha seguida); quem já está travado fica travado
 * com `reason` nulo, pois só o admin destrava.
 */
export interface Decision {
  lock: boolean;
  reason: string | null;
  consecutiveFailures: number;
}

export function decide(state: LockState, outcome: MeasureOutcome): Decision {
  if (!outcome.ok) {
    const consecutiveFailures = state.consecutiveFailures + 1;
    const reason = consecutiveFailures >= MAX_FAILURES ? UNAVAILABLE : null;
    return { lock: state.locked || reason !== null, reason, consecutiveFailures };
  }
  const worst = outcome.usage
    .map((u) => ({ metric: u.metric, ratio: u.value / u.limit }))
    .filter((u) => u.ratio >= LOCK_AT)
    .sort((a, b) => b.ratio - a.ratio)[0];
  const reason = worst ? `${worst.metric} em ${Math.floor(worst.ratio * 100)}% da cota` : null;
  return { lock: state.locked || reason !== null, reason, consecutiveFailures: 0 };
}
