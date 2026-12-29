import type { PipelineRunView } from '@zerocast/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mergeRuns, RunHistory, runTime } from './run-history';

describe('runTime', () => {
  const now = new Date(2026, 11, 19, 15, 30);

  it('hoje → só a hora', () => {
    expect(runTime(new Date(2026, 11, 19, 9, 5), now)).toBe('09:05');
  });

  it('ontem → "ontem, " e a hora', () => {
    expect(runTime(new Date(2026, 11, 18, 22, 40), now)).toBe('ontem, 22:40');
  });

  it('antes de ontem → data e hora', () => {
    expect(runTime(new Date(2026, 11, 17, 8, 0), now)).toBe('17/12, 08:00');
  });

  it('ontem atravessando o mês', () => {
    expect(runTime(new Date(2026, 10, 30, 23, 0), new Date(2026, 11, 1, 0, 30))).toBe(
      'ontem, 23:00',
    );
  });
});

describe('mergeRuns', () => {
  const run = (id: string, createdAt: string, status: PipelineRunView['status'] = 'ready') =>
    ({ id, createdAt, status }) as PipelineRunView;

  it('a lista do servidor substitui a local', () => {
    const local = [run('a', '2026-12-19T10:00:00Z', 'processing')];
    const server = [run('a', '2026-12-19T10:00:00Z')];
    expect(mergeRuns(server, local)).toEqual(server);
  });

  it('mantém no topo um run local mais novo que o servidor ainda não devolveu', () => {
    const fresh = run('b', '2026-12-19T11:00:00Z', 'queued');
    const old = run('a', '2026-12-19T10:00:00Z');
    expect(mergeRuns([old], [fresh, old])).toEqual([fresh, old]);
  });

  it('descarta um run local mais antigo que o servidor não devolveu mais', () => {
    const gone = run('z', '2026-12-18T09:00:00Z');
    const kept = run('a', '2026-12-19T10:00:00Z');
    expect(mergeRuns([kept], [kept, gone])).toEqual([kept]);
  });

  it('servidor vazio → só o run local ativo continua', () => {
    const active = run('b', '2026-12-19T11:00:00Z', 'processing');
    const done = run('a', '2026-12-18T10:00:00Z');
    expect(mergeRuns([], [active, done])).toEqual([active]);
  });
});

describe('RunHistory', () => {
  afterEach(cleanup);

  it('run de clipe aposentado mostra o título do clipe, não o slug', () => {
    const run = {
      id: 'r1',
      clipSlug: 'sintel-clip',
      status: 'ready',
      createdAt: '2026-12-19T10:00:00.000Z',
      renditions: [],
      expired: true,
      assembling: false,
    } as unknown as PipelineRunView;
    render(<RunHistory runs={[run]} selectedId="r1" onSelect={vi.fn()} />);
    const item = screen.getByRole('button');
    expect(item.textContent).toMatch(/^Sintel \(clipe\) · /);
    expect(item.textContent).not.toMatch(/sintel-clip/);
  });
});
