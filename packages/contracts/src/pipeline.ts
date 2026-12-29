/**
 * Clipe curto usado na demonstração do pipeline de conversão. Tem crédito e licença próprios:
 * não precisa ser de um filme do catálogo.
 */
export interface DemoClip {
  slug: string;
  /** Ex.: 'Sprite Fright (clipe)'. */
  title: string;
  durationSeconds: number;
  /** `demo/posters/<slug>.jpg` nos clipes ativos; o pôster do filme nos aposentados. */
  posterPath: string;
  /** Atribuição exigida pela licença (CC BY): obra, autor e página da obra. */
  credit: { work: string; author: string; url: string };
  /** Ex.: `{ name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }`. */
  license: { name: string; url: string };
  /** Aposentado: não aceita run novo, mas continua exibível nos runs antigos. */
  retired: boolean;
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
  /** Início da conversão (ISO); `null` enquanto na fila. */
  startedAt: string | null;
  /** Fim da conversão, concluída ou falha (ISO); `null` antes disso. */
  finishedAt: string | null;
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
  /** `true` com o run ainda ativo e o master já em montagem (etapa "montando"). */
  assembling: boolean;
}

export interface PipelineStatusView {
  locked: boolean;
  dailyRemaining: number;
  /** Conversões que a conta ainda pode criar hoje (dia UTC); `null` para visitante. */
  accountRemaining: number | null;
  /** `clipSlug`s com run `ready` da conta hoje (dia UTC); `[]` para visitante. */
  convertedToday: string[];
}

/** Runs da conta criados nas últimas 24 h, do mais novo para o mais antigo. */
export interface PipelineRunListView {
  runs: PipelineRunView[];
}
