import type { WatchProgress } from '@zerocast/contracts';

const MIN_RATIO = 0.05;
const MAX_RATIO = 0.95;

/** Em andamento: entre 5% (inclusive) e 95% (exclusive) da duração. */
export function isInProgress({ positionSeconds, durationSeconds }: WatchProgress): boolean {
  if (!(durationSeconds > 0)) return false;
  const ratio = positionSeconds / durationSeconds;
  return ratio >= MIN_RATIO && ratio < MAX_RATIO;
}

/** `754` → `"12:34"`; `3725` → `"1:02:05"`. */
export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
