import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildPosterArgs, buildRenditionArgs } from './ffmpeg-args.js';
import { selectLadder } from './ladder.js';
import { buildMasterPlaylist } from './master-playlist.js';
import { probe } from './probe.js';
import { normalizeVtt, srtToVtt } from './srt-to-vtt.js';
import { parseSubsArg } from './subs-arg.js';

const OUT_ROOT = resolve(import.meta.dirname, '..', 'out').replaceAll('\\', '/');

function fail(message: string): never {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function requireBinary(name: string): void {
  const res = spawnSync(name, ['-version'], { stdio: 'ignore' });
  if (res.error || res.status !== 0) {
    fail(`'${name}' não encontrado no PATH. Instale o FFmpeg (https://ffmpeg.org/download.html).`);
  }
}

function runFfmpeg(args: string[], label: string): void {
  console.log(`> ffmpeg ${label}`);
  const res = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], {
    stdio: 'inherit',
  });
  if (res.status !== 0) fail(`ffmpeg falhou em ${label}`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' },
      slug: { type: 'string' },
      subs: { type: 'string', multiple: true },
    },
  });
  const { input, slug } = values;
  if (!input || !slug) {
    fail(
      'uso: media:encode --input <arquivo> --slug <slug> [--subs <lang>=<arquivo.srt|.vtt> ...]',
    );
  }
  if (!/^[a-z0-9-]+$/.test(slug)) fail('slug deve conter apenas a-z, 0-9 e hífen');

  const subs = (values.subs ?? []).map((spec) => {
    const sub = parseSubsArg(spec);
    if (!existsSync(sub.path)) fail(`arquivo de legenda não encontrado: '${sub.path}'`);
    return sub;
  });

  requireBinary('ffmpeg');
  requireBinary('ffprobe');

  const source = await probe(input);
  const renditions = selectLadder(source.width);
  const catalogDir = `${OUT_ROOT}/catalog/${slug}`;

  for (const r of renditions) {
    mkdirSync(`${catalogDir}/${r.name}`, { recursive: true });
    runFfmpeg(buildRenditionArgs(input, catalogDir, r, source.fps), r.name);
  }

  const masterFile = `${OUT_ROOT}/m/${slug}/master.m3u8`;
  mkdirSync(dirname(masterFile), { recursive: true });
  writeFileSync(masterFile, buildMasterPlaylist(slug, renditions, source));

  runFfmpeg(
    buildPosterArgs(input, `${catalogDir}/poster.jpg`, source.durationSeconds * 0.1),
    'poster',
  );

  for (const { lang, path } of subs) {
    const text = readFileSync(path, 'utf8');
    const vtt = extname(path).toLowerCase() === '.vtt' ? normalizeVtt(text) : srtToVtt(text);
    mkdirSync(`${catalogDir}/subs`, { recursive: true });
    writeFileSync(`${catalogDir}/subs/${lang}.vtt`, vtt);
  }

  console.log(`Pronto: ${OUT_ROOT} (${renditions.map((r) => r.name).join(', ')})`);
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
