import { InvokeCommand, type LambdaClient } from '@aws-sdk/client-lambda';
import { claimAssembly, completeRun, finishRendition, startRendition } from '@zerocast/db';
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
    if ((await startRendition(this.db, runId, rendition, new Date())) !== 'started') return;
    const { shouldAssemble } = await finishRendition(
      this.db,
      runId,
      rendition,
      { status: 'done', segmentCount: SYNTHETIC_SEGMENTS, ...SYNTHETIC[rendition] },
      new Date(),
    );
    if (shouldAssemble) await this.assemble(runId);
  }

  async assemble(runId: string): Promise<void> {
    this.calls.push({ action: 'assemble', runId });
    if (!this.autocomplete) return;
    const claimed = await claimAssembly(this.db, runId, new Date());
    if (claimed) await completeRun(this.db, runId, claimed.doneRenditions.length, new Date());
  }
}
