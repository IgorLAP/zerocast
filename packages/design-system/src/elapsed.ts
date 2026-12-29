/**
 * Tempo decorrido de `fromIso` até `toMs` (epoch em ms): '12,3 s' abaixo de 1 minuto,
 * '1 min 05 s' a partir dele. Trunca em vez de arredondar, para não mostrar '60,0 s'
 * logo antes de virar minuto. Nunca negativo; data inválida conta como zero.
 */
export function formatElapsed(fromIso: string, toMs: number): string {
  const diff = toMs - Date.parse(fromIso);
  // NaN > 0 é falso: data inválida cai no zero junto com o negativo.
  const ms = diff > 0 ? diff : 0;
  if (ms < 60_000) {
    const tenths = Math.floor(ms / 100);
    return `${Math.floor(tenths / 10)},${tenths % 10} s`;
  }
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes} min ${seconds} s`;
}
