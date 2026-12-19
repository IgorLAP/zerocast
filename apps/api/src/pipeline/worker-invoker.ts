import { InvokeCommand, type LambdaClient } from '@aws-sdk/client-lambda';
import {
  claimAssembly,
  completeRun,
  finishRendition,
  pipelineRenditions,
  startRendition,
} from '@zerocast/db';
import { eq, max } from 'drizzle-orm';
import type { RenditionName } from '@zerocast/hls';
import type { Database } from '../db/db.module.js';

export const WORKER_INVOKER = Symbol('WORKER_INVOKER');

/** Aciona o worker de conversão sem esperar o resultado (o worker grava o estado no banco). */
export interface WorkerInvoker {
  convert(runId: string, rendition: RenditionName): Promise<void>;
  assemble(runId: string): Promise<void>;
}

/** Invocação assíncrona (`Event`) da Lambda do worker: uma por rendition, mais a montagem. */
export class AwsWorkerInvoker implements WorkerInvoker {
  private readonly encoder = new TextEncoder();

  constructor(
    private readonly client: LambdaClient,
    private readonly functionName: string,
  ) {}

  convert(runId: string, rendition: RenditionName): Promise<void> {
    return this.invoke({ runId, rendition });
  }

  assemble(runId: string): Promise<void> {
    return this.invoke({ runId, action: 'assemble' });
  }

  private async invoke(payload: object): Promise<void> {
    await this.client.send(
      new InvokeCommand({
        FunctionName: this.functionName,
        InvocationType: 'Event',
        Payload: this.encoder.encode(JSON.stringify(payload)),
      }),
    );
  }
}

export type WorkerCall =
  | { action: 'convert'; runId: string; rendition: RenditionName }
  | { action: 'assemble'; runId: string };

/** Métricas sintéticas por qualidade, para o raio-x ter números plausíveis sem FFmpeg. */
const SYNTHETIC: Record<RenditionName, { durationMs: number; outputBytes: number }> = {
  '360p': { durationMs: 4_000, outputBytes: 3_500_000 },
  '480p': { durationMs: 6_000, outputBytes: 5_800_000 },
  '720p': { durationMs: 10_000, outputBytes: 11_000_000 },
  '1080p': { durationMs: 18_000, outputBytes: 19_500_000 },
};
const SYNTHETIC_SEGMENTS = 5;

/**
 * Invoker de dev/teste/e2e: registra as chamadas. Com `autocomplete`, faz o papel do worker no
 * banco (inicia e conclui cada rendition, monta e fecha o run), sem FFmpeg nem envio ao R2.
 * A linha do tempo fica coerente: cada rendition conclui `durationMs` depois de iniciar, e o
 * run monta e fica pronto no instante em que a última conclui (alguns segundos no futuro).
 */
export class FakeWorkerInvoker implements WorkerInvoker {
  readonly calls: WorkerCall[] = [];

  constructor(
    private readonly db: Database,
    private readonly autocomplete: boolean,
  ) {}

  async convert(runId: string, rendition: RenditionName): Promise<void> {
    this.calls.push({ action: 'convert', runId, rendition });
    if (!this.autocomplete) return;
    const startedAt = new Date();
    if ((await startRendition(this.db, runId, rendition, startedAt)) !== 'started') return;
    const metrics = SYNTHETIC[rendition];
    const { shouldAssemble } = await finishRendition(
      this.db,
      runId,
      rendition,
      { status: 'done', segmentCount: SYNTHETIC_SEGMENTS, ...metrics },
      new Date(startedAt.getTime() + metrics.durationMs),
    );
    if (!shouldAssemble) return;
    this.calls.push({ action: 'assemble', runId });
    await this.assembleAt(runId, await this.lastFinishedAt(runId));
  }

  async assemble(runId: string): Promise<void> {
    this.calls.push({ action: 'assemble', runId });
    if (!this.autocomplete) return;
    await this.assembleAt(runId, new Date());
  }

  private async assembleAt(runId: string, at: Date): Promise<void> {
    const claimed = await claimAssembly(this.db, runId, at);
    if (claimed) await completeRun(this.db, runId, claimed.doneRenditions.length, at);
  }

  private async lastFinishedAt(runId: string): Promise<Date> {
    const [row] = await this.db
      .select({ at: max(pipelineRenditions.finishedAt) })
      .from(pipelineRenditions)
      .where(eq(pipelineRenditions.runId, runId));
    return row?.at ?? new Date();
  }
}
