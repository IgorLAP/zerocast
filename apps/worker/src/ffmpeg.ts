import { buildRenditionArgs, type Rendition } from '@zerocast/hls';
import { spawn } from 'node:child_process';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface Encoder {
  /** Converte `input` na qualidade `r`, gravando a playlist e os segmentos em `{outDir}/{r.name}/`. */
  encode(
    input: string,
    outDir: string,
    r: Rendition,
    fps: number,
  ): Promise<{ segmentCount: number }>;
}

/** Quanto do stderr do FFmpeg guardar para o motivo da falha. */
const STDERR_TAIL = 4096;

/**
 * Preset do x264 no worker. O `medium` padrão (que o catálogo continua usando) gastou ~376 GB-s
 * por run de 20 s em produção, acima do orçamento de 300 GB-s da spec (§5.3); o `veryfast`
 * troca um pouco de compressão por tempo de Lambda.
 */
const WORKER_X264_PRESET = 'veryfast';

/** Argumentos do FFmpeg para uma qualidade, como o worker os roda. */
export function workerFfmpegArgs(
  input: string,
  outDir: string,
  r: Rendition,
  fps: number,
): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    ...buildRenditionArgs(input, outDir, r, fps, { preset: WORKER_X264_PRESET }),
  ];
}

/** Encoder que roda o binário `ffmpegPath` com os argumentos de `@zerocast/hls`. */
export function createEncoder(ffmpegPath: string): Encoder {
  return {
    async encode(input, outDir, r, fps) {
      const dir = join(outDir, r.name);
      await mkdir(dir, { recursive: true });
      await run(ffmpegPath, workerFfmpegArgs(input, outDir, r, fps));
      const files = await readdir(dir);
      return { segmentCount: files.filter((f) => f.endsWith('.m4s')).length };
    },
  };
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL);
    });
    child.on('error', (err) => {
      reject(new Error(`Não foi possível executar o FFmpeg (${err.message})`));
    });
    child.on('close', (code, signal) => {
      if (code === 0) return resolve();
      const lastLine = stderr.trim().split(/\r?\n/).at(-1);
      const status = code === null ? `interrompido por ${signal}` : `saiu com código ${code}`;
      reject(new Error(`FFmpeg ${status}${lastLine ? `: ${lastLine}` : ''}`));
    });
  });
}
