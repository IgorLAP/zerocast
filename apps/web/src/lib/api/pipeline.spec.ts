import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ apiFetch }));

import {
  createPipelineRun,
  fetchCurrentPipelineRun,
  fetchPipelineRun,
  fetchPipelineStatus,
} from './pipeline';

describe('api do pipeline', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue('resposta');
  });

  it('status lê GET /pipeline/status', async () => {
    expect(await fetchPipelineStatus()).toBe('resposta');
    expect(apiFetch).toHaveBeenCalledWith('/pipeline/status');
  });

  it('criar envia o clipe em POST /pipeline/runs', async () => {
    expect(await createPipelineRun('sintel-clip')).toBe('resposta');
    expect(apiFetch).toHaveBeenCalledWith('/pipeline/runs', {
      method: 'POST',
      json: { clipSlug: 'sintel-clip' },
    });
  });

  it('run atual lê GET /pipeline/runs/current', async () => {
    expect(await fetchCurrentPipelineRun()).toBe('resposta');
    expect(apiFetch).toHaveBeenCalledWith('/pipeline/runs/current');
  });

  it('run por id codifica o id na URL', async () => {
    expect(await fetchPipelineRun('a/b')).toBe('resposta');
    expect(apiFetch).toHaveBeenCalledWith('/pipeline/runs/a%2Fb');
  });
});
