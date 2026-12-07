import { AUDIO_KBPS, outputHeight, type Rendition } from './ladder.js';

export function buildMasterPlaylist(
  slug: string,
  renditions: Rendition[],
  source: { width: number; height: number },
): string {
  const sorted = [...renditions].sort((a, b) => b.width - a.width);
  const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS'];
  for (const r of sorted) {
    const bandwidth = (r.maxrateKbps + AUDIO_KBPS) * 1000;
    const average = (r.videoKbps + AUDIO_KBPS) * 1000;
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},AVERAGE-BANDWIDTH=${average},RESOLUTION=${r.width}x${outputHeight(r, source)},CODECS="${r.codecs}"`,
      `../../catalog/${slug}/${r.name}/index.m3u8`,
    );
  }
  return lines.join('\n') + '\n';
}
