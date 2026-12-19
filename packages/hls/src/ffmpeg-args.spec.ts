import { describe, expect, it } from 'vitest';
import { buildPosterArgs, buildRenditionArgs } from './ffmpeg-args.js';
import { LADDER } from './ladder.js';

describe('buildRenditionArgs', () => {
  const args = buildRenditionArgs('in.mp4', 'out/catalog/x', LADDER[1]!, 24);

  it('contém os parâmetros de encode', () => {
    const pairs: [string, string][] = [
      ['-g', '48'],
      ['-keyint_min', '48'],
      ['-b:v', '2800k'],
      ['-maxrate', '2996k'],
      ['-bufsize', '4200k'],
      ['-vf', 'scale=1280:-2'],
      ['-hls_time', '6'],
      ['-start_number', '1'],
      ['-pix_fmt', 'yuv420p'],
      ['-hls_segment_type', 'fmp4'],
      ['-hls_fmp4_init_filename', 'init.mp4'],
      ['-hls_segment_filename', 'out/catalog/x/720p/seg_%05d.m4s'],
    ];
    for (const [flag, value] of pairs) {
      const i = args.indexOf(flag);
      expect(i, flag).toBeGreaterThanOrEqual(0);
      expect(args[i + 1]).toBe(value);
    }
  });

  it('seleciona streams de forma determinística e ignora legendas', () => {
    const maps = args.flatMap((a, i) => (a === '-map' ? [args[i + 1]] : []));
    expect(maps).toEqual(['0:v:0', '0:a:0?']);
    expect(args).toContain('-sn');
  });

  it('termina no index.m3u8 da qualidade', () => {
    expect(args.at(-1)).toBe('out/catalog/x/720p/index.m3u8');
  });

  it('sem preset usa o padrão do x264 (não passa -preset)', () => {
    expect(args).not.toContain('-preset');
  });

  it('com preset passa -preset logo depois do codec de vídeo', () => {
    const fast = buildRenditionArgs('in.mp4', 'out', LADDER[1]!, 24, { preset: 'veryfast' });
    const i = fast.indexOf('libx264');
    expect(fast.slice(i + 1, i + 3)).toEqual(['-preset', 'veryfast']);
  });
});

describe('buildPosterArgs', () => {
  it('extrai um frame JPEG de 1280 de largura', () => {
    const args = buildPosterArgs('in.mp4', 'p.jpg', 12.5);
    expect(args).toContain('12.5');
    expect(args).toContain('scale=1280:-2');
    expect(args.at(-1)).toBe('p.jpg');
  });
});
