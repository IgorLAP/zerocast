import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { CLIP_SECONDS, getDemoClip } from '@zerocast/catalog';
import { headersFor } from '@zerocast/hls';
import { buildClipArgs, buildClipPosterArgs } from './clip-args.js';
import { createR2Client } from './r2-client.js';

const ENV_FILE = resolve(import.meta.dirname, '..', '.env.local');
const USAGE = `uso: media:clip <arquivo-fonte> <clipSlug> <início-s> [duração-s=${CLIP_SECONDS}]`;

function fail(message: string): never {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

  const [source, clipSlug, startArg, durationArg = String(CLIP_SECONDS)] = process.argv.slice(2);
  if (!source || !clipSlug || startArg === undefined) fail(USAGE);
  const clip = getDemoClip(clipSlug);
  if (!clip) fail(`clipSlug '${clipSlug}' desconhecido (veja demoClips em @zerocast/catalog)`);
  if (!existsSync(source)) fail(`arquivo-fonte não encontrado: ${source}`);
  const NUMBER = /^\d+(\.\d+)?$/;
  if (!NUMBER.test(startArg)) fail(`início inválido: '${startArg}'`);
  if (!NUMBER.test(durationArg) || Number(durationArg) <= 0) {
    fail(`duração inválida: '${durationArg}'`);
  }
  const start = Number(startArg);
  const duration = Number(durationArg);

  const probeRes = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (probeRes.error || probeRes.status !== 0) {
    fail("'ffmpeg' não encontrado no PATH. Instale o FFmpeg (https://ffmpeg.org/download.html).");
  }

  const key = `demo/sources/${clipSlug}.mp4`;
  const { client, bucket } = createR2Client(); // falha cedo se faltar variável, antes de gastar CPU
  const dir = await mkdtemp(join(tmpdir(), 'zerocast-clip-'));
  try {
    const output = join(dir, `${clipSlug}.mp4`);
    console.log(`> ffmpeg recorte de ${duration}s a partir de ${start}s`);
    const res = spawnSync(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', ...buildClipArgs(source, output, start, duration)],
      { stdio: 'inherit' },
    );
    if (res.status !== 0) throw new Error('ffmpeg falhou ao recortar o clipe');

    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: await readFile(output),
        ContentType: 'video/mp4',
        CacheControl: 'private, no-store',
      }),
    );
    console.log(`enviado: ${key} (bucket '${bucket}')`);

    // Pôster público (demo/posters/, fora das regras de expiração), servido pelo cache do Cloudflare.
    const posterKey = clip.posterPath;
    const posterFile = join(dir, `${clipSlug}.jpg`);
    console.log(`> ffmpeg pôster do quadro em ${start + duration / 2}s`);
    const posterRes = spawnSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        ...buildClipPosterArgs(source, start, duration, posterFile),
      ],
      { stdio: 'inherit' },
    );
    if (posterRes.status !== 0) throw new Error('ffmpeg falhou ao gerar o pôster');

    const { contentType, cacheControl } = headersFor(posterKey);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: posterKey,
        Body: await readFile(posterFile),
        ContentType: contentType,
        CacheControl: cacheControl,
      }),
    );
    console.log(`enviado: ${posterKey} (bucket '${bucket}')`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
