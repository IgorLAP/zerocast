import type { PipelineRunView } from './pipeline.js';

/** Métricas vigiadas pela guard de custo, na ordem em que aparecem no painel. */
export const USAGE_METRICS = [
  'lambdaRequests',
  'lambdaGbSeconds',
  'sqsRequests',
  'r2StorageGb',
  'r2ClassA',
  'r2ClassB',
] as const;

export type UsageMetricName = (typeof USAGE_METRICS)[number];

/** Fração da cota que liga a trava de custo (a guard trava ao chegar a 80%). */
export const LOCK_THRESHOLD = 0.8;

/** Medição mais recente de uma métrica. `percent` = value/limit × 100, com uma casa decimal. */
export interface AdminUsageNow {
  metric: UsageMetricName;
  value: number;
  limit: number;
  percent: number;
  takenAt: string;
}

export interface AdminCostLock {
  locked: boolean;
  reason: string | null;
  lockedAt: string | null;
  releasedAt: string | null;
  consecutiveFailures: number;
}

/** `GET /admin/overview`. */
export interface AdminOverview {
  usage: AdminUsageNow[];
  lock: AdminCostLock;
  runs: { active: number; today: number };
}

export interface AdminUsageSeries {
  metric: UsageMetricName;
  limit: number;
  points: { takenAt: string; value: number }[];
}

/** `GET /admin/usage`: snapshots desde `from` (início do mês UTC). */
export interface AdminUsage {
  from: string;
  series: AdminUsageSeries[];
}

/** Run de qualquer conta no formato do raio-x, com o e-mail da conta (mascarado para `demo_admin`). */
export interface AdminRunView extends PipelineRunView {
  accountEmail: string;
}

/** `GET /admin/runs`: runs de todas as contas criados nas últimas 24 h, do mais novo ao mais antigo. */
export interface AdminRunList {
  runs: AdminRunView[];
}
