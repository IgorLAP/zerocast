import { describe, expect, it } from 'vitest';
import { HLS_CONFIG, labelForWidth } from './hls-config';

describe('hls-config', () => {
  it('HLS_CONFIG tem exatamente os valores acordados', () => {
    expect(HLS_CONFIG).toEqual({
      capLevelToPlayerSize: true,
      maxBufferLength: 30,
      maxMaxBufferLength: 60,
      startLevel: -1,
    });
  });

  it('rotula pela largura, não pela altura', () => {
    expect(labelForWidth(1920)).toBe('1080p');
    expect(labelForWidth(1280)).toBe('720p');
    expect(labelForWidth(854)).toBe('480p');
    expect(labelForWidth(640)).toBe('360p');
    expect(labelForWidth(1000)).toBe('1000w');
  });
});
