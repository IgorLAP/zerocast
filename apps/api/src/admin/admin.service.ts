import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminOverview,
  type AdminUsage,
  type AdminUsageNow,
  USAGE_METRICS,
  type UsageMetricName,
} from '@zerocast/contracts';
import { costLock, pipelineRuns, usageSnapshots } from '@zerocast/db';
import { asc, count, desc, eq, gte, inArray } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';

type Snapshot = typeof usageSnapshots.$inferSelect;

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function startOfUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** value/limit em percentual, com uma casa decimal. */
function percentOf(value: number, limit: number): number {
  return limit > 0 ? Math.round((value / limit) * 1000) / 10 : 0;
}

/** Leitura do estado da guard de custo e da fila para o painel admin. */
@Injectable()
export class AdminService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async overview(): Promise<AdminOverview> {
    const now = new Date();
    const [latest, lockRows, activeRows, todayRows] = await Promise.all([
      this.latestSnapshots(),
      this.db.select().from(costLock).where(eq(costLock.id, 1)),
      this.db
        .select({ n: count() })
        .from(pipelineRuns)
        .where(inArray(pipelineRuns.status, ['queued', 'processing'])),
      this.db
        .select({ n: count() })
        .from(pipelineRuns)
        .where(gte(pipelineRuns.createdAt, startOfUtcDay(now))),
    ]);
    const lock = lockRows[0]!; // linha única, inserida pela migração

    const usage: AdminUsageNow[] = [];
    for (const metric of USAGE_METRICS) {
      const snap = latest.get(metric);
      if (!snap) continue;
      usage.push({
        metric,
        value: snap.value,
        limit: snap.limit,
        percent: percentOf(snap.value, snap.limit),
        takenAt: snap.takenAt.toISOString(),
      });
    }

    return {
      usage,
      lock: {
        locked: lock.locked,
        reason: lock.reason,
        lockedAt: lock.lockedAt?.toISOString() ?? null,
        releasedAt: lock.releasedAt?.toISOString() ?? null,
        consecutiveFailures: lock.consecutiveFailures,
      },
      runs: { active: activeRows[0]!.n, today: todayRows[0]!.n },
    };
  }

  async usage(): Promise<AdminUsage> {
    const from = startOfUtcMonth(new Date());
    const [latest, rows] = await Promise.all([
      this.latestSnapshots(),
      this.db
        .select({
          metric: usageSnapshots.metric,
          value: usageSnapshots.value,
          takenAt: usageSnapshots.takenAt,
        })
        .from(usageSnapshots)
        .where(gte(usageSnapshots.takenAt, from))
        .orderBy(asc(usageSnapshots.takenAt)),
    ]);

    return {
      from: from.toISOString(),
      series: USAGE_METRICS.map((metric) => ({
        metric,
        limit: latest.get(metric)?.limit ?? 0,
        points: rows
          .filter((r) => r.metric === metric)
          .map((r) => ({ takenAt: r.takenAt.toISOString(), value: r.value })),
      })),
    };
  }

  /** Snapshot mais recente de cada métrica conhecida. */
  private async latestSnapshots(): Promise<Map<UsageMetricName, Snapshot>> {
    const rows = await this.db
      .selectDistinctOn([usageSnapshots.metric])
      .from(usageSnapshots)
      .where(inArray(usageSnapshots.metric, [...USAGE_METRICS]))
      .orderBy(usageSnapshots.metric, desc(usageSnapshots.takenAt));
    return new Map(rows.map((r) => [r.metric as UsageMetricName, r]));
  }
}
