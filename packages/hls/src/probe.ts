import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export interface SourceInfo {
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
}

interface RawStream {
  codec_type?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  duration?: string;
}

function parseFraction(value: string | undefined): number {
  const [num, den] = (value ?? '').split('/').map(Number);
  if (num === undefined || den === undefined || !(den > 0)) return NaN;
  return num / den;
}

export function parseFfprobe(json: unknown): SourceInfo {
  const data = (json ?? {}) as { streams?: RawStream[]; format?: { duration?: string } };
  const video = data.streams?.find((s) => s.codec_type === 'video');
  if (!video) throw new Error('Nenhum stream de vídeo encontrado');

  const fps = parseFraction(video.r_frame_rate);
  const duration = Number(data.format?.duration ?? video.duration);
  const { width, height } = video;
  if (!width || !height || !Number.isFinite(fps) || fps <= 0 || !Number.isFinite(duration)) {
    throw new Error('Metadados de vídeo inválidos');
  }
  return { width, height, fps, durationSeconds: duration };
}

const execFileAsync = promisify(execFile);

/** Lê os metadados de `inputPath` com o `ffprobe` (do PATH, ou `ffprobePath`). */
export async function probe(inputPath: string, ffprobePath = 'ffprobe'): Promise<SourceInfo> {
  const { stdout } = await execFileAsync(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_streams',
    '-show_format',
    inputPath,
  ]);
  return parseFfprobe(JSON.parse(stdout));
}
