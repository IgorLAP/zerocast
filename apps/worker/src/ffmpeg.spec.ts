import { LADDER, probe, type Rendition } from '@zerocast/hls';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEncoder, workerFfmpegArgs } from './ffmpeg.js';

const FFMPEG = process.env['FFMPEG_PATH'] ?? 'ffmpeg';
const FFPROBE = process.env['FFPROBE_PATH'] ?? 'ffprobe';
const available = (bin: string) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;
const ffmpegAvailable = available(FFMPEG) && available(FFPROBE);
const R360 = LADDER.find((r) => r.name === '360p') as Rendition;

describe('workerFfmpegArgs', () => {
  it('usa o preset veryfast do x264 (orçamento de GB-s por run) e só loga erros', () => {
    const args = workerFfmpegArgs('in.mp4', 'out', R360, 24);
    expect(args.slice(0, 3)).toEqual(['-hide_banner', '-loglevel', 'error']);
    const i = args.indexOf('libx264');
    expect(args.slice(i + 1, i + 3)).toEqual(['-preset', 'veryfast']);
  });
});

describe('createEncoder', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerocast-ffmpeg-test-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('binário ausente → erro legível', async () => {
    const encoder = createEncoder(join(dir, 'nao-existe'));
    await expect(encoder.encode(join(dir, 'x.mp4'), dir, R360, 24)).rejects.toThrow(
      /^Não foi possível executar o FFmpeg/,
    );
  });

  describe.runIf(ffmpegAvailable)('com o FFmpeg real', () => {
    it('converte uma entrada sintética em HLS fMP4 360p', async () => {
      const input = join(dir, 'source.mp4');
      const gen = spawnSync(FFMPEG, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=24:duration=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        input,
      ]);
      expect(gen.status).toBe(0);

      const source = await probe(input, FFPROBE);
      expect(source).toMatchObject({ width: 320, height: 180, fps: 24 });

      const out = join(dir, 'out');
      const { segmentCount } = await createEncoder(FFMPEG).encode(input, out, R360, source.fps);

      const files = await readdir(join(out, '360p'));
      const segments = files.filter((f) => /^seg_\d{5}\.m4s$/.test(f));
      expect(files).toContain('init.mp4');
      expect(segments.length).toBeGreaterThan(0);
      expect(segmentCount).toBe(segments.length);
      const playlist = await readFile(join(out, '360p', 'index.m3u8'), 'utf8');
      expect(playlist).toContain('#EXT-X-MAP:URI="init.mp4"');
      expect(playlist).toContain('#EXT-X-ENDLIST');
      for (const segment of segments) expect(playlist).toContain(segment);
    });

    it('entrada inválida → erro com o código de saída e a mensagem do FFmpeg', async () => {
      const input = join(dir, 'quebrado.mp4');
      await writeFile(input, 'isto não é um vídeo');
      await expect(createEncoder(FFMPEG).encode(input, dir, R360, 24)).rejects.toThrow(
        /^FFmpeg saiu com código \d+: .+/,
      );
    });
  });
});
