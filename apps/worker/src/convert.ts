import { finishRendition, startRendition, type RenditionResult } from '@zerocast/db';
import { LADDER, type RenditionName, type SourceInfo } from '@zerocast/hls';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { assembleRun, type AssembleDeps } from './assemble.js';
import { describeError, step } from './errors.js';
import type { Encoder } from './ffmpeg.js';
import { fetchSource } from './source.js';

export interface ConvertDeps extends AssembleDeps {
  encoder: Encoder;
}

/**
 * Converte uma qualidade do run: baixa a fonte, roda o FFmpeg, envia para
 * `demo/runs/{runId}/{rendition}/` e grava o resultado. Run inativo: não faz nada; rendition já
 * final: só tenta a montagem (idempotente), que uma queda anterior pode ter deixado para trás. Erro em qualquer etapa vira `failed` com o motivo (sem lançar, para a Lambda não repetir);
 * o diretório temporário sempre é apagado. Quem fecha a junção monta o master.
 */
export async function convertRendition(
  deps: ConvertDeps,
  runId: string,
  name: RenditionName,
): Promise<void> {
  const state = await startRendition(deps.db, runId, name, deps.now());
  if (state === 'run_not_active') return;
  if (state === 'already_final') {
    // Nova tentativa depois de uma queda entre a conclusão e a montagem: a junção pode ter
    // fechado sem master. `claimAssembly` só segue se for o caso, e uma vez só.
    await assembleRun(deps, runId);
    return;
  }

  const startedAt = deps.now().getTime();
  const workDir = await mkdtemp(join(deps.tmpDir, 'zerocast-'));
  let source: SourceInfo | undefined;
  let result: RenditionResult;
  try {
    const rendition = LADDER.find((r) => r.name === name);
    if (!rendition) throw new Error(`Qualidade desconhecida: ${name}`);
    const fetched = await fetchSource(deps, runId, workDir);
    source = fetched.info;
    const outDir = join(workDir, 'out');
    const { segmentCount } = await step('Falha na conversão', () =>
      deps.encoder.encode(fetched.file, outDir, rendition, fetched.info.fps),
    );
    await rm(fetched.file); // libera o /tmp antes do envio
    const { bytes } = await step('Falha no envio da qualidade', () =>
      deps.storage.uploadDir(join(outDir, name), `demo/runs/${runId}/${name}`),
    );
    result = {
      status: 'done',
      durationMs: deps.now().getTime() - startedAt,
      outputBytes: bytes,
      segmentCount,
    };
  } catch (err) {
    result = { status: 'failed', error: describeError(err) };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }

  const { shouldAssemble } = await finishRendition(deps.db, runId, name, result, deps.now());
  if (shouldAssemble) await assembleRun(deps, runId, source);
}
