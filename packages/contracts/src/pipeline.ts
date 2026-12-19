/** Clipe curto do catálogo usado na demonstração do pipeline de conversão. */
export interface DemoClip {
  slug: string;
  title: string;
  filmSlug: string;
  durationSeconds: number;
  posterPath: string;
}

export interface CreatePipelineRunRequest {
  clipSlug: string;
}

export interface CreatePipelineRunResponse {
  runId: string;
}

export type PipelineRenditionName = '360p' | '480p' | '720p' | '1080p';

export interface PipelineRenditionView {
  name: PipelineRenditionName;
  status: 'queued' | 'processing' | 'done' | 'failed';
  queuedMs: number | null;
  durationMs: number | null;
  outputBytes: number | null;
  segmentCount: number | null;
  error: string | null;
}

export interface PipelineRunView {
  id: string;
  clipSlug: string;
  status: 'queued' | 'processing' | 'ready' | 'failed';
  error: string | null;
  createdAt: string;
  readyAt: string | null;
  renditions: PipelineRenditionView[];
  /** `m/demo-{id}/master.m3u8` quando `ready` e não expirado; senão `null`. */
  masterUrlPath: string | null;
  /** `true` quando o run está `ready` há mais de 24 h. */
  expired: boolean;
}

export interface PipelineStatusView {
  locked: boolean;
  dailyRemaining: number;
}
