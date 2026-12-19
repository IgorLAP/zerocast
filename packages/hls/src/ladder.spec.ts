import { describe, expect, it } from 'vitest';
import { LADDER, outputHeight, selectLadder } from './ladder.js';

const names = (w: number) => selectLadder(w).map((r) => r.name);

describe('selectLadder', () => {
  it('1920 gera as 4 qualidades', () => {
    expect(selectLadder(1920)).toHaveLength(4);
  });
  it('1280 gera 720p, 480p, 360p', () => {
    expect(names(1280)).toEqual(['720p', '480p', '360p']);
  });
  it('fonte pequena mantém ao menos 360p', () => {
    expect(names(426)).toEqual(['360p']);
  });
});

describe('outputHeight', () => {
  it('mantém o aspecto e arredonda para par', () => {
    const [r1080, r720] = LADDER;
    expect(outputHeight(r1080!, { width: 1920, height: 818 })).toBe(818);
    expect(outputHeight(r720!, { width: 1920, height: 818 })).toBe(546);
    expect(outputHeight(r720!, { width: 1920, height: 1080 })).toBe(720);
  });
});
