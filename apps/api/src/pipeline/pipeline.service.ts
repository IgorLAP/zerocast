import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { getDemoClip } from '@zerocast/catalog';
import type { PipelineRunListView, PipelineRunView, PipelineStatusView } from '@zerocast/contracts';
import {
  costLock,
  markStaleRenditions,
  pipelineRenditions,
  pipelineRuns,
  SYSTEM_RUN_ERRORS,
  WORKER_UNAVAILABLE_ERROR,
} from '@zerocast/db';
import { LADDER } from '@zerocast/hls';
import { and, count, desc, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions.service.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../db/db.module.js';
import { toRunView } from './run-view.js';
import { WORKER_INVOKER, type WorkerInvoker } from './worker-invoker.js';

/** Runs criados por dia UTC, somando todas as contas. */
export const DAILY_RUN_QUOTA = 20;
/**
 * Runs criados por conta por dia UTC: uma conta não monopoliza a cota global. Falhos contam,
 * menos os de falha alheia ao usuário (worker indisponível, trava de custo).
 */
export const ACCOUNT_DAILY_RUN_QUOTA = 3;
/** Um run concluído continua sendo o "atual" da conta por este tempo (e a janela do histórico). */
export const CURRENT_WINDOW_MS = 24 * 3_600_000;
/** Teto defensivo do histórico: com os limites diários, a janela de 24 h não passa de ~6 runs. */
const HISTORY_LIMIT = 10;
/** Chave do `pg_advisory_xact_lock` que serializa a criação de runs (cota diária global). */
const CREATE_LOCK_KEY = sql`hashtext('zerocast:pipeline:create-run')`;
const ACTIVE = ['queued', 'processing'] as const;

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

@Injectable()
export class PipelineService {
  private readonly logger = new Logger(PipelineService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(WORKER_INVOKER) private readonly worker: WorkerInvoker,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Sem `userId` (visitante), `accountRemaining` é `null` e `convertedToday` vazio. */
  async status(userId?: string): Promise<PipelineStatusView> {
    const now = new Date();
    const [lock] = await this.db.select({ locked: costLock.locked }).from(costLock);
    const used = await this.runsToday(this.db, now);
    const account = userId
      ? {
          accountRemaining: Math.max(
            0,
            ACCOUNT_DAILY_RUN_QUOTA - (await this.runsToday(this.db, now, userId)),
          ),
          convertedToday: await this.clipsConvertedToday(this.db, now, userId),
        }
      : { accountRemaining: null, convertedToday: [] };
    return {
      locked: lock?.locked ?? false,
      dailyRemaining: Math.max(0, DAILY_RUN_QUOTA - used),
      ...account,
    };
  }

  /**
   * Os limites são conferidos e o run é criado numa transação sob um advisory lock global:
   * duas criações simultâneas (mesma conta, ou a 20ª e a 21ª do dia) nunca passam juntas.
   * O worker é acionado depois do commit, fora da transação.
   */
  async create(user: SessionUser, clipSlug: string): Promise<string> {
    if (!user.emailConfirmed) {
      throw new ForbiddenException({
        code: 'email_not_confirmed',
        message: 'Confirme seu e-mail para usar a demonstração.',
      });
    }
    if (!getDemoClip(clipSlug)) {
      throw new BadRequestException({ code: 'unknown_clip', message: 'Clipe desconhecido.' });
    }
    const names = LADDER.map((r) => r.name);
    const runId = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${CREATE_LOCK_KEY})`);
      const [lock] = await tx.select({ locked: costLock.locked }).from(costLock);
      if (lock?.locked) {
        throw new HttpException(
          {
            code: 'cost_lock',
            message: 'A demonstração está pausada para conter custos. Tente mais tarde.',
          },
          HttpStatus.LOCKED,
        );
      }
      const [active] = await tx
        .select({ id: pipelineRuns.id })
        .from(pipelineRuns)
        .where(and(eq(pipelineRuns.userId, user.id), inArray(pipelineRuns.status, ACTIVE)))
        .limit(1);
      if (active) {
        throw new ConflictException({
          code: 'run_in_progress',
          message: 'Você já tem uma conversão em andamento.',
          runId: active.id,
        });
      }
      const now = new Date();
      if ((await this.clipsConvertedToday(tx, now, user.id, clipSlug)).length > 0) {
        throw new ConflictException({
          code: 'clip_already_converted',
          message: 'Você já converteu este clipe hoje. Escolha outro ou volte amanhã.',
        });
      }
      if ((await this.runsToday(tx, now, user.id)) >= ACCOUNT_DAILY_RUN_QUOTA) {
        throw new HttpException(
          {
            code: 'account_daily_quota',
            message: 'Você já usou as 3 conversões de hoje. Volte amanhã.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if ((await this.runsToday(tx, now)) >= DAILY_RUN_QUOTA) {
        throw new HttpException(
          {
            code: 'daily_quota',
            message: 'A cota de conversões de hoje acabou. Volte amanhã.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const [run] = await tx
        .insert(pipelineRuns)
        .values({ userId: user.id, clipSlug })
        .returning({ id: pipelineRuns.id });
      await tx.insert(pipelineRenditions).values(names.map((name) => ({ runId: run!.id, name })));
      return run!.id;
    });

    const results = await Promise.allSettled(names.map((name) => this.worker.convert(runId, name)));
    const failure = results.find((r) => r.status === 'rejected');
    if (failure) {
      this.logger.error(`Falha ao acionar o worker do run ${runId}`, failure.reason);
      await this.failRun(runId, WORKER_UNAVAILABLE_ERROR);
      throw new BadGatewayException({
        code: 'worker_unavailable',
        message: 'Não foi possível iniciar a conversão. Tente de novo em instantes.',
      });
    }
    return runId;
  }

  /** O run mais recente da conta, se ativo ou concluído nas últimas 24 h. */
  async current(userId: string): Promise<PipelineRunView | null> {
    await this.sweepStale();
    const now = new Date();
    const [run] = await this.db
      .select()
      .from(pipelineRuns)
      .where(eq(pipelineRuns.userId, userId))
      .orderBy(desc(pipelineRuns.createdAt))
      .limit(1);
    if (!run) return null;
    const finishedAt = run.readyAt ?? run.createdAt;
    const active = (ACTIVE as readonly string[]).includes(run.status);
    if (!active && now.getTime() - finishedAt.getTime() > CURRENT_WINDOW_MS) return null;
    return this.view(run, now);
  }

  /** Runs da conta criados nas últimas 24 h, do mais novo para o mais antigo. */
  async list(userId: string): Promise<PipelineRunListView> {
    await this.sweepStale();
    const now = new Date();
    const runs = await this.db
      .select()
      .from(pipelineRuns)
      .where(
        and(
          eq(pipelineRuns.userId, userId),
          gte(pipelineRuns.createdAt, new Date(now.getTime() - CURRENT_WINDOW_MS)),
        ),
      )
      .orderBy(desc(pipelineRuns.createdAt))
      .limit(HISTORY_LIMIT);
    return { runs: await runViews(this.db, runs, now) };
  }

  async get(userId: string, runId: string): Promise<PipelineRunView> {
    await this.sweepStale();
    const [run] = await this.db
      .select()
      .from(pipelineRuns)
      .where(and(eq(pipelineRuns.id, runId), eq(pipelineRuns.userId, userId)));
    if (!run) throw runNotFound();
    return this.view(run, new Date());
  }

  private async view(run: typeof pipelineRuns.$inferSelect, now: Date): Promise<PipelineRunView> {
    const [view] = await runViews(this.db, [run], now);
    return view!;
  }

  /**
   * Vence as renditions paradas e aciona a montagem dos runs cuja junção fechou. É manutenção do
   * sistema, não ação de quem lê: roda nas leituras do dono e nas do admin (`demo_admin` incluso).
   */
  async sweepStale(): Promise<void> {
    const toAssemble = await markStaleRenditions(this.db, new Date(), this.env.workerTimeoutS);
    await Promise.all(
      toAssemble.map((runId) =>
        this.worker.assemble(runId).catch((error: unknown) => {
          this.logger.error(`Falha ao acionar a montagem do run ${runId}`, error);
        }),
      ),
    );
  }

  /**
   * Runs criados no dia UTC de `now`. Na cota global contam todos, falhos inclusive; no limite
   * da conta (`userId`), as falhas de sistema ficam de fora.
   */
  private async runsToday(
    db: Pick<Database, 'select'>,
    now: Date,
    userId?: string,
  ): Promise<number> {
    const [row] = await db
      .select({ value: count() })
      .from(pipelineRuns)
      .where(
        and(
          gte(pipelineRuns.createdAt, startOfUtcDay(now)),
          userId ? eq(pipelineRuns.userId, userId) : undefined,
          userId
            ? notInArray(sql`coalesce(${pipelineRuns.error}, '')`, [...SYSTEM_RUN_ERRORS])
            : undefined,
        ),
      );
    return row?.value ?? 0;
  }

  /** `clipSlug`s com run `ready` da conta no dia UTC de `now` (só `clipSlug`, se dado). */
  private async clipsConvertedToday(
    db: Pick<Database, 'selectDistinct'>,
    now: Date,
    userId: string,
    clipSlug?: string,
  ): Promise<string[]> {
    const rows = await db
      .selectDistinct({ clipSlug: pipelineRuns.clipSlug })
      .from(pipelineRuns)
      .where(
        and(
          eq(pipelineRuns.userId, userId),
          eq(pipelineRuns.status, 'ready'),
          gte(pipelineRuns.createdAt, startOfUtcDay(now)),
          clipSlug ? eq(pipelineRuns.clipSlug, clipSlug) : undefined,
        ),
      )
      .orderBy(pipelineRuns.clipSlug);
    return rows.map((r) => r.clipSlug);
  }

  /** Run ativo e as renditions não finais dele → `failed` com `reason`. */
  private async failRun(runId: string, reason: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const failed = await tx
        .update(pipelineRuns)
        .set({ status: 'failed', error: reason })
        .where(and(eq(pipelineRuns.id, runId), inArray(pipelineRuns.status, ACTIVE)))
        .returning({ id: pipelineRuns.id });
      if (failed.length === 0) return;
      await tx
        .update(pipelineRenditions)
        .set({ status: 'failed', error: reason, finishedAt: new Date() })
        .where(
          and(eq(pipelineRenditions.runId, runId), inArray(pipelineRenditions.status, ACTIVE)),
        );
    });
  }
}

/** Raio-x de cada run, na mesma ordem, com as renditions buscadas numa consulta só. */
export async function runViews(
  db: Pick<Database, 'select'>,
  runs: (typeof pipelineRuns.$inferSelect)[],
  now: Date,
): Promise<PipelineRunView[]> {
  if (runs.length === 0) return [];
  const renditions = await db
    .select()
    .from(pipelineRenditions)
    .where(
      inArray(
        pipelineRenditions.runId,
        runs.map((r) => r.id),
      ),
    );
  return runs.map((run) =>
    toRunView(
      run,
      renditions.filter((r) => r.runId === run.id),
      now,
    ),
  );
}

export function runNotFound(): NotFoundException {
  return new NotFoundException({ code: 'not_found', message: 'Execução não encontrada.' });
}
