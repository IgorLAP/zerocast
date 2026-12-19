import { claimAssembly, completeRun, failRun } from '@zerocast/db';
import { buildMasterPlaylist, LADDER } from '@zerocast/hls';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describeError, step } from './errors.js';
import { fetchSource, type SourceDeps } from './source.js';

export interface AssembleDeps extends SourceDeps {
  now(): Date;
  tmpDir: string;
}

type Dimensions = { width: number; height: number };

/**
 * Monta o master do run com as qualidades `done` e o envia para `m/demo-{runId}/master.m3u8`
 * (depois de todas as qualidades, que já estão no R2). Idempotente: só quem reserva a montagem
 * com `claimAssembly` segue. Sem nenhuma `done`, o run falha sem master. `source` evita baixar a
 * fonte de novo quando quem chama já leu os metadados.
 */
export async function assembleRun(
  deps: AssembleDeps,
  runId: string,
  source?: Dimensions,
): Promise<void> {
  const claim = await claimAssembly(deps.db, runId, deps.now());
  if (!claim) return;
  const renditions = LADDER.filter((r) => claim.doneRenditions.includes(r.name));
  try {
    if (renditions.length === 0) {
      await completeRun(deps.db, runId, 0, deps.now());
      return;
    }
    const dimensions = source ?? (await readSource(deps, runId));
    const master = buildMasterPlaylist(
      renditions,
      dimensions,
      (r) => `../../demo/runs/${runId}/${r.name}/index.m3u8`,
    );
    await step('Falha no envio do master', () =>
      deps.storage.put(`m/demo-${runId}/master.m3u8`, master),
    );
  } catch (err) {
    // A reserva não se repete: sem isto o run ficaria preso em `processing`.
    await failRun(deps.db, runId, describeError(err));
    return;
  }
  await completeRun(deps.db, runId, renditions.length, deps.now());
}

async function readSource(deps: AssembleDeps, runId: string): Promise<Dimensions> {
  const dir = await mkdtemp(join(deps.tmpDir, 'zerocast-'));
  try {
    return (await fetchSource(deps, runId, dir)).info;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
