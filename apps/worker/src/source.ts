import { findDemoClip } from '@zerocast/catalog';
import { schema, type Database } from '@zerocast/db';
import type { SourceInfo } from '@zerocast/hls';
import { eq } from 'drizzle-orm';
import { join } from 'node:path';
import { step } from './errors.js';
import type { Storage } from './r2.js';

export type Probe = (file: string) => Promise<SourceInfo>;

export interface SourceDeps {
  db: Database;
  storage: Storage;
  probe: Probe;
}

/** Baixa a fonte do clipe do run (`demo/sources/{clipSlug}.mp4`) para `dir` e lê os metadados. */
export async function fetchSource(
  deps: SourceDeps,
  runId: string,
  dir: string,
): Promise<{ file: string; info: SourceInfo }> {
  const [run] = await deps.db
    .select({ clipSlug: schema.pipelineRuns.clipSlug })
    .from(schema.pipelineRuns)
    .where(eq(schema.pipelineRuns.id, runId));
  if (!run) throw new Error('Run não encontrado');
  if (!findDemoClip(run.clipSlug)) {
    throw new Error(`Clipe de demonstração desconhecido: ${run.clipSlug}`);
  }
  const file = join(dir, 'source.mp4');
  await step('Falha ao baixar a fonte', () =>
    deps.storage.download(`demo/sources/${run.clipSlug}.mp4`, file),
  );
  const info = await step('Falha ao ler os metadados da fonte', () => deps.probe(file));
  return { file, info };
}
