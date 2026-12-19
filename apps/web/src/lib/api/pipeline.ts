import type {
  CreatePipelineRunResponse,
  PipelineRunView,
  PipelineStatusView,
} from '@zerocast/contracts';
import { apiFetch } from './client';

export function fetchPipelineStatus(): Promise<PipelineStatusView> {
  return apiFetch<PipelineStatusView>('/pipeline/status');
}

export function createPipelineRun(clipSlug: string): Promise<CreatePipelineRunResponse> {
  return apiFetch<CreatePipelineRunResponse>('/pipeline/runs', {
    method: 'POST',
    json: { clipSlug },
  });
}

/** Run mais recente da conta (ativo ou pronto há menos de 24 h), ou `null`. */
export function fetchCurrentPipelineRun(): Promise<PipelineRunView | null> {
  return apiFetch<PipelineRunView | null>('/pipeline/runs/current');
}

export function fetchPipelineRun(id: string): Promise<PipelineRunView> {
  return apiFetch<PipelineRunView>(`/pipeline/runs/${encodeURIComponent(id)}`);
}
