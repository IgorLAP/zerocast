import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminOverview,
  type AdminRunList,
  type AdminRunView,
  type AdminUsage,
  type AdminUsageNow,
  USAGE_METRICS,
  type UsageMetricName,
} from '@zerocast/contracts';
import { costLock, pipelineRuns, usageSnapshots, users } from '@zerocast/db';
import { asc, count, desc, eq, gte, inArray, type SQL } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions.service.js';
import { DB, type Database } from '../db/db.module.js';
import {
  CURRENT_WINDOW_MS,
  PipelineService,
  runNotFound,
  runViews,
} from '../pipeline/pipeline.service.js';
import { maskEmail } from './mask-email.js';

type Snapshot = typeof usageSnapshots.$inferSelect;

/** Teto da fila do admin: 24 h cobrem no máximo dois dias UTC, ou seja, até 40 runs pela cota global. */
const RUNS_LIMIT = 50;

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
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly pipeline: PipelineService,
  ) {}

  async overview(): Promise<AdminOverview> {
    // Mesma varredura de `adminViews`: sem ela, um run travado contaria como ativo e manteria a
    // Visão geral pollando a cada 1,5 s.
    await this.pipeline.sweepStale();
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

  /** Runs de todas as contas criados nas últimas 24 h, do mais novo para o mais antigo. */
  async runs(viewer: SessionUser): Promise<AdminRunList> {
    const since = new Date(Date.now() - CURRENT_WINDOW_MS);
    return { runs: await this.adminViews(viewer, gte(pipelineRuns.createdAt, since), RUNS_LIMIT) };
  }

  async run(viewer: SessionUser, runId: string): Promise<AdminRunView> {
    const [view] = await this.adminViews(viewer, eq(pipelineRuns.id, runId), 1);
    if (!view) throw runNotFound();
    return view;
  }

  /** Raio-x com o e-mail da conta; para `demo_admin`, mascarado se a conta não for a da sessão. */
  private async adminViews(
    viewer: SessionUser,
    where: SQL,
    limit: number,
  ): Promise<AdminRunView[]> {
    // Mesma varredura do GET do dono: manutenção do sistema (vence o que já passou do prazo e
    // aciona a montagem), não escrita a pedido de quem lê, então vale também para `demo_admin`.
    // Sem ela, um run travado ficaria `processing` (e o polling da aba Fila ativo) por até 24 h.
    await this.pipeline.sweepStale();
    const rows = await this.db
      .select({ run: pipelineRuns, email: users.email })
      .from(pipelineRuns)
      .innerJoin(users, eq(users.id, pipelineRuns.userId))
      .where(where)
      .orderBy(desc(pipelineRuns.createdAt))
      .limit(limit);
    const views = await runViews(
      this.db,
      rows.map((r) => r.run),
      new Date(),
    );
    return views.map((view, i) => {
      const { run, email } = rows[i]!;
      const masked = viewer.role === 'demo_admin' && run.userId !== viewer.id;
      return { ...view, accountEmail: masked ? maskEmail(email) : email };
    });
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
