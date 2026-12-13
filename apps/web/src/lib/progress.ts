import type { WatchProgress } from '@zerocast/contracts';

/** Abaixo disso conta como play sem querer: não oferece retomada. */
const MIN_SECONDS = 10;
/** Em vídeo curto, o mínimo cai para esta fração da duração (vale abaixo de 200 s). */
const MIN_RATIO = 0.05;
/** A partir daqui conta como assistido (créditos finais). */
const MAX_RATIO = 0.95;

/**
 * Em andamento: da posição mínima (10 s, ou 5% da duração se for menor) até antes de 95%.
 * Mínimo fixo em vez de só proporcional: 5% de um filme de 2 h seriam 6 min sem retomada.
 */
export function isInProgress({ positionSeconds, durationSeconds }: WatchProgress): boolean {
  if (!(durationSeconds > 0)) return false;
  const minPosition = Math.min(MIN_SECONDS, durationSeconds * MIN_RATIO);
  return positionSeconds >= minPosition && positionSeconds < durationSeconds * MAX_RATIO;
}

/** `754` → `"12:34"`; `3725` → `"1:02:05"`. */
export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
