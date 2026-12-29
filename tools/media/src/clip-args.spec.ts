import { describe, expect, it } from 'vitest';
import { buildClipArgs, buildClipPosterArgs } from './clip-args.js';

describe('buildClipArgs', () => {
  const args = buildClipArgs('filme.mkv', 'saida.mp4', 120, 30);

  it('usa -ss antes de -i (seek rápido) e -t depois', () => {
    expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
    expect(args[args.indexOf('-ss') + 1]).toBe('120');
    expect(args[args.indexOf('-i') + 1]).toBe('filme.mkv');
    expect(args.indexOf('-t')).toBeGreaterThan(args.indexOf('-i'));
    expect(args[args.indexOf('-t') + 1]).toBe('30');
  });

  it('reencoda em H.264/AAC com largura 1920 e faststart', () => {
    expect(args[args.indexOf('-c:v') + 1]).toBe('libx264');
    expect(args[args.indexOf('-c:a') + 1]).toBe('aac');
    expect(args[args.indexOf('-vf') + 1]).toBe('scale=1920:-2');
    expect(args[args.indexOf('-movflags') + 1]).toBe('+faststart');
    expect(args[args.indexOf('-pix_fmt') + 1]).toBe('yuv420p');
  });

  it('mapeia só vídeo e áudio e descarta legendas', () => {
    expect(args).toContain('-sn');
    expect(args.join(' ')).toContain('-map 0:v:0 -map 0:a:0?');
  });

  it('grava no arquivo de saída por último, sobrescrevendo', () => {
    expect(args.at(-1)).toBe('saida.mp4');
    expect(args).toContain('-y');
  });
});

describe('buildClipPosterArgs', () => {
  const args = buildClipPosterArgs('in.mp4', 30, 20, 'out.jpg');

  it('busca o quadro do meio do trecho antes de -i', () => {
    expect(args.join(' ')).toContain('-ss 40');
    expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
    expect(args[args.indexOf('-i') + 1]).toBe('in.mp4');
  });

  it('extrai um único quadro em JPEG de 1280 de largura', () => {
    expect(args.join(' ')).toContain('-frames:v 1');
    expect(args[args.indexOf('-q:v') + 1]).toBe('3');
    expect(args[args.indexOf('-vf') + 1]).toBe('scale=1280:-2');
  });

  it('grava no arquivo de saída por último, sobrescrevendo', () => {
    expect(args.at(-1)).toBe('out.jpg');
    expect(args).toContain('-y');
  });
});
