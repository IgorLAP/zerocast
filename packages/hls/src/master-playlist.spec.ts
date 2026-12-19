import { describe, expect, it } from 'vitest';
import { selectLadder } from './ladder.js';
import { buildMasterPlaylist } from './master-playlist.js';

describe('buildMasterPlaylist', () => {
  const out = buildMasterPlaylist(
    selectLadder(1280),
    { width: 1920, height: 818 },
    (r) => `../../catalog/sintel/${r.name}/index.m3u8`,
  );

  it('começa com o cabeçalho HLS v7', () => {
    expect(out.startsWith('#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS')).toBe(true);
  });

  it('descreve a variante 720p seguida da URI relativa', () => {
    expect(out).toContain(
      '#EXT-X-STREAM-INF:BANDWIDTH=3124000,AVERAGE-BANDWIDTH=2928000,RESOLUTION=1280x546,CODECS="avc1.640028,mp4a.40.2"\n../../catalog/sintel/720p/index.m3u8',
    );
  });

  it('lista do maior para o menor', () => {
    const uris = out.split('\n').filter((l) => l.endsWith('index.m3u8'));
    expect(uris.map((u) => u.split('/')[4])).toEqual(['720p', '480p', '360p']);
  });

  it('usa a URI de variante fornecida (demo)', () => {
    const demo = buildMasterPlaylist(
      selectLadder(1280),
      { width: 1920, height: 818 },
      (r) => `../../demo/runs/abc/${r.name}/index.m3u8`,
    );
    const uris = demo.split('\n').filter((l) => l.endsWith('index.m3u8'));
    expect(uris).toEqual([
      '../../demo/runs/abc/720p/index.m3u8',
      '../../demo/runs/abc/480p/index.m3u8',
      '../../demo/runs/abc/360p/index.m3u8',
    ]);
  });
});
