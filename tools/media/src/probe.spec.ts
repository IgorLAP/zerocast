import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFfprobe } from './probe.js';

const fixture: unknown = JSON.parse(
  readFileSync(new URL('./__fixtures__/ffprobe-1080p.json', import.meta.url), 'utf8'),
);

describe('parseFfprobe', () => {
  it('extrai largura, altura, fps e duração', () => {
    expect(parseFfprobe(fixture)).toEqual({
      width: 1920,
      height: 1080,
      fps: 24,
      durationSeconds: 5,
    });
  });

  it('lança erro quando não há stream de vídeo', () => {
    expect(() => parseFfprobe({ streams: [{ codec_type: 'audio' }], format: {} })).toThrow(
      'Nenhum stream de vídeo encontrado',
    );
  });

  it('usa a duração do stream quando o format não traz duração', () => {
    const json = {
      streams: [
        {
          codec_type: 'video',
          width: 640,
          height: 360,
          r_frame_rate: '30000/1001',
          duration: '2.5',
        },
      ],
    };
    const info = parseFfprobe(json);
    expect(info.durationSeconds).toBe(2.5);
    expect(info.fps).toBeCloseTo(29.97, 2);
  });

  it('lança erro para entrada inválida', () => {
    expect(() => parseFfprobe(null)).toThrow('Nenhum stream de vídeo encontrado');
    expect(() =>
      parseFfprobe({
        streams: [{ codec_type: 'video', width: 1, height: 1, r_frame_rate: '0/0' }],
      }),
    ).toThrow('Metadados de vídeo inválidos');
  });
});
