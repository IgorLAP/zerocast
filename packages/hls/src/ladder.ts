export interface Rendition {
  name: '1080p' | '720p' | '480p' | '360p';
  width: number;
  videoKbps: number;
  maxrateKbps: number;
  bufsizeKbps: number;
  profile: 'high' | 'main';
  level: '4.0' | '3.1';
  codecs: string;
}

export type RenditionName = Rendition['name'];

export const AUDIO_KBPS = 128;

const HIGH = 'avc1.640028,mp4a.40.2';
const MAIN = 'avc1.4d401f,mp4a.40.2';

export const LADDER: readonly Rendition[] = [
  {
    name: '1080p',
    width: 1920,
    videoKbps: 5000,
    maxrateKbps: 5350,
    bufsizeKbps: 7500,
    profile: 'high',
    level: '4.0',
    codecs: HIGH,
  },
  {
    name: '720p',
    width: 1280,
    videoKbps: 2800,
    maxrateKbps: 2996,
    bufsizeKbps: 4200,
    profile: 'high',
    level: '4.0',
    codecs: HIGH,
  },
  {
    name: '480p',
    width: 854,
    videoKbps: 1400,
    maxrateKbps: 1498,
    bufsizeKbps: 2100,
    profile: 'main',
    level: '3.1',
    codecs: MAIN,
  },
  {
    name: '360p',
    width: 640,
    videoKbps: 800,
    maxrateKbps: 856,
    bufsizeKbps: 1200,
    profile: 'main',
    level: '3.1',
    codecs: MAIN,
  },
];

/** Qualidades cuja largura não excede a da fonte; a menor está sempre presente. */
export function selectLadder(sourceWidth: number): Rendition[] {
  const selected = LADDER.filter((r) => r.width <= sourceWidth);
  const lowest = LADDER[LADDER.length - 1] as Rendition;
  return selected.length > 0 ? selected : [lowest];
}

export function outputHeight(r: Rendition, source: { width: number; height: number }): number {
  return Math.round((r.width * source.height) / source.width / 2) * 2;
}
