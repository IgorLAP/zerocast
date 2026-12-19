/** Argumentos do ffmpeg para recortar um trecho e reencodar em H.264/AAC 1080p. */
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
    '-vf',
    'scale=-2:1080',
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
