import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import type { AdminUsage, AdminUsageSeries, UsageMetricName } from '@zerocast/contracts';
import { ApiClient, errorMessage } from '../core/api';
import {
  formatDateTime,
  formatDayMonth,
  formatNumber,
  formatPercentShort,
  LOCK_PERCENT,
  METRIC_LABELS,
} from '../shared/format';

/** Geometria do gráfico, em unidades do `viewBox`. */
const WIDTH = 320;
const HEIGHT = 140;
const PLOT = { left: 40, right: WIDTH - 8, top: 8, bottom: HEIGHT - 20 };
const DAY_MS = 24 * 60 * 60 * 1000;

interface ChartRow {
  time: string;
  value: string;
  percent: string;
}

interface Chart {
  metric: UsageMetricName;
  label: string;
  /** `null` na série vazia. */
  ariaLabel: string | null;
  /** `points` da `<polyline>` ("x,y x,y …"). */
  line: string;
  last: { x: number; y: number } | null;
  rows: ChartRow[];
}

const yOf = (percent: number) => {
  const clamped = Math.min(100, Math.max(0, percent));
  return PLOT.top + (PLOT.bottom - PLOT.top) * (1 - clamped / 100);
};

const round = (n: number) => Math.round(n * 10) / 10;

/** Consumo: o histórico do mês por métrica, um gráfico de linha pequeno para cada (small multiples). */
@Component({
  selector: 'app-usage-page',
  templateUrl: './usage-page.html',
  styleUrl: './usage-page.css',
})
export class UsagePage implements OnInit {
  private readonly api = inject(ApiClient);

  protected readonly usage = signal<AdminUsage | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly viewBox = `0 0 ${WIDTH} ${HEIGHT}`;
  protected readonly plot = PLOT;
  protected readonly thresholdY = yOf(LOCK_PERCENT);
  protected readonly thresholdLabel = formatPercentShort(LOCK_PERCENT);

  /** Eixo X: do dia 1 ao último dia do mês de `from` (UTC). */
  protected readonly axis = computed(() => {
    const usage = this.usage();
    if (!usage) return null;
    const from = new Date(usage.from);
    const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1);
    const end = Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1);
    const lastDay = Math.round((end - start) / DAY_MS);
    const xOf = (time: number) =>
      PLOT.left + ((PLOT.right - PLOT.left) * (time - start)) / (end - start);
    return { xOf, lastDay, lastDayX: xOf(start + (lastDay - 1) * DAY_MS) };
  });

  protected readonly charts = computed(() => {
    const usage = this.usage();
    const axis = this.axis();
    if (!usage || !axis) return [];
    return usage.series.map((series) => this.chart(series, axis.xOf));
  });

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      this.usage.set(await this.api.get<AdminUsage>('/admin/usage'));
    } catch (error) {
      this.loadError.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  private chart(series: AdminUsageSeries, xOf: (time: number) => number): Chart {
    const label = METRIC_LABELS[series.metric];
    const points = [...series.points]
      .map((point) => ({
        ...point,
        time: Date.parse(point.takenAt),
        percent: series.limit > 0 ? round((point.value / series.limit) * 100) : 0,
      }))
      .sort((a, b) => a.time - b.time);
    const coords = points.map((point) => ({
      x: round(xOf(point.time)),
      y: round(yOf(point.percent)),
    }));
    const last = points.at(-1);
    return {
      metric: series.metric,
      label,
      ariaLabel: last
        ? `${label}: ${formatPercentShort(last.percent)} do limite em ${formatDayMonth(last.takenAt)}`
        : null,
      line: coords.map(({ x, y }) => `${x},${y}`).join(' '),
      last: coords.at(-1) ?? null,
      rows: points.map((point) => ({
        time: formatDateTime(point.takenAt),
        value: formatNumber(point.value),
        percent: formatPercentShort(point.percent),
      })),
    };
  }
}
