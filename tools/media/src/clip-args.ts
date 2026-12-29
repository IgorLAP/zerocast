/** Argumentos do ffmpeg para recortar um trecho e reencodar em H.264/AAC com 1920 de largura (altura proporcional). */
export function buildClipArgs(
  input: string,
  output: string,
  startSeconds: number,
  durationSeconds: number,
): string[] {
  return [
    '-y',
    '-ss',
    String(startSeconds),
    '-i',
    input,
    '-t',
    String(durationSeconds),
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-sn',
    '-vf',
    'scale=1920:-2',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    output,
  ];
}

/** Argumentos do ffmpeg para extrair o pôster: um quadro JPEG do meio do trecho, com 1280 de largura. */
export function buildClipPosterArgs(
  source: string,
  startSeconds: number,
  durationSeconds: number,
  output: string,
): string[] {
  return [
    '-y',
    '-ss',
    String(startSeconds + durationSeconds / 2),
    '-i',
    source,
    '-frames:v',
    '1',
    '-vf',
    'scale=1280:-2',
    '-q:v',
    '3',
    output,
  ];
}
