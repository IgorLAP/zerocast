import type {
  CreatePipelineRunResponse,
  PipelineRunListView,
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

/** Runs da conta criados nas últimas 24 h, do mais novo para o mais antigo. */
export function fetchPipelineRuns(): Promise<PipelineRunListView> {
  return apiFetch<PipelineRunListView>('/pipeline/runs');
}

export function fetchPipelineRun(id: string): Promise<PipelineRunView> {
  return apiFetch<PipelineRunView>(`/pipeline/runs/${encodeURIComponent(id)}`);
}
