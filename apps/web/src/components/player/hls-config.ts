export const HLS_CONFIG = {
  capLevelToPlayerSize: true,
  maxBufferLength: 30,
  maxMaxBufferLength: 60,
  startLevel: -1,
} as const;

export interface QualityLevel {
  index: number;
  width: number;
  height: number;
  bitrate: number;
  label: string;
}

export type PlayerErrorKind = 'network' | 'media' | 'unsupported';

export interface PlayerError {
  kind: PlayerErrorKind;
  message: string;
}

export const ERROR_MESSAGES: Record<PlayerErrorKind, string> = {
  network: 'Não foi possível carregar o vídeo. Verifique sua conexão e tente novamente.',
  media: 'Ocorreu um erro na reprodução do vídeo.',
  unsupported: 'Seu navegador não suporta a reprodução deste vídeo.',
};

const LABELS_BY_WIDTH: Record<number, string> = {
  1920: '1080p',
  1280: '720p',
  854: '480p',
  640: '360p',
};

// O rótulo vem da largura porque filmes widescreen têm alturas como 818 ou 546.
export function labelForWidth(width: number): string {
  return LABELS_BY_WIDTH[width] ?? `${width}w`;
}
