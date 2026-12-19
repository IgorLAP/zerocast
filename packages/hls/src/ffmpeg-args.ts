import { AUDIO_KBPS, type Rendition } from './ladder.js';

/** Presets do x264, do mais rápido (pior compressão) ao mais lento. */
export type X264Preset =
  | 'ultrafast'
  | 'superfast'
  | 'veryfast'
  | 'faster'
  | 'fast'
  | 'medium'
  | 'slow'
  | 'slower'
  | 'veryslow';

export interface RenditionArgsOptions {
  /** Sem valor, o x264 usa o próprio padrão (`medium`). */
  preset?: X264Preset;
}

export function buildRenditionArgs(
  input: string,
  outDir: string,
  r: Rendition,
  fps: number,
  options: RenditionArgsOptions = {},
): string[] {
  const gop = String(Math.round(fps * 2));
  const dir = `${outDir}/${r.name}`;
  return [
    '-y',
    '-i',
    input,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-sn',
    '-c:v',
    'libx264',
    ...(options.preset ? ['-preset', options.preset] : []),
    '-profile:v',
    r.profile,
    '-level',
    r.level,
    '-b:v',
    `${r.videoKbps}k`,
    '-maxrate',
    `${r.maxrateKbps}k`,
    '-bufsize',
    `${r.bufsizeKbps}k`,
    '-vf',
    `scale=${r.width}:-2`,
    '-pix_fmt',
    'yuv420p',
    '-g',
    gop,
    '-keyint_min',
    gop,
    '-sc_threshold',
    '0',
    '-c:a',
    'aac',
    '-b:a',
    `${AUDIO_KBPS}k`,
    '-ar',
    '48000',
    '-ac',
    '2',
    '-f',
    'hls',
    '-hls_time',
    '6',
    '-start_number',
    '1',
    '-hls_playlist_type',
    'vod',
    '-hls_segment_type',
    'fmp4',
    '-hls_flags',
    'independent_segments',
    '-hls_fmp4_init_filename',
    'init.mp4',
    '-hls_segment_filename',
    `${dir}/seg_%05d.m4s`,
    `${dir}/index.m3u8`,
  ];
}

export function buildPosterArgs(input: string, outFile: string, atSeconds: number): string[] {
  return [
    '-y',
    '-ss',
    String(atSeconds),
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    'scale=1280:-2',
    '-q:v',
    '3',
    outFile,
  ];
}
