import { LOCK_THRESHOLD, type UsageMetricName } from '@zerocast/contracts';

/** Rótulo legível de cada métrica vigiada pela guard de custo. */
export const METRIC_LABELS: Record<UsageMetricName, string> = {
  lambdaRequests: 'Requisições da Lambda',
  lambdaGbSeconds: 'GB-segundos da Lambda',
  sqsRequests: 'Requisições do SQS',
  r2StorageGb: 'Armazenamento do R2 (GB)',
  r2ClassA: 'Operações classe A do R2',
  r2ClassB: 'Operações classe B do R2',
};

/** Limiar da trava em pontos percentuais (80). */
export const LOCK_PERCENT = LOCK_THRESHOLD * 100;

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const percentOneDecimal = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const percentShort = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });

/** `1000000` → "1.000.000". */
export const formatNumber = (value: number) => number.format(value);
/** `85` → "85,0%". */
export const formatPercent = (percent: number) => `${percentOneDecimal.format(percent)}%`;
/** `12` → "12%", `12.34` → "12,3%". */
export const formatPercentShort = (percent: number) => `${percentShort.format(percent)}%`;
/** Data e hora locais, curtas ("29/12/2026, 08:00"). */
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
/** Dia e mês locais ("29/12"). */
export const formatDayMonth = (iso: string) => dayMonth.format(new Date(iso));
