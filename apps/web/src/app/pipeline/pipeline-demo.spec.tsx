import type { PipelineRunView } from '@zerocast/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ apiFetch: vi.fn(), hasSessionHint: vi.fn() }));
vi.mock('../../lib/api/client', () => ({ apiFetch: mock.apiFetch }));
vi.mock('../../lib/session-hint', () => ({ hasSessionHint: mock.hasSessionHint }));
vi.mock('../../components/player/video-player', () => ({
  VideoPlayer: () => <div data-testid="player" />,
}));
const toast = vi.hoisted(() => ({ toastError: vi.fn(), showToast: vi.fn() }));
vi.mock('../../lib/toast', () => toast);

import { PipelineDemo } from './pipeline-demo';
import { runTime } from './run-history';

const LOCK_NOTICE =
  'Demonstração pausada. Este é um projeto de portfólio que roda 100% dentro das cotas gratuitas de cloud. Para garantir custo zero, a conversão de vídeos é pausada automaticamente quando o uso mensal chega perto do limite. Os filmes do catálogo continuam disponíveis normalmente.';
const QUOTA_NOTICE = 'As conversões de hoje acabaram; volte amanhã.';
const ACCOUNT_NOTICE = 'Você já usou as 3 conversões de hoje; volte amanhã.';
const INTRO =
  'Esta página é uma demonstração do funcionamento interno do zerocast: a fila, a conversão das 4 qualidades em paralelo e a montagem do master HLS. Os clipes são trechos curtos de filmes abertos, de propósito: assim a conversão é segura e cabe nas cotas gratuitas.';
const STATUS = { locked: false, dailyRemaining: 5, accountRemaining: 3, convertedToday: [] };

const me = { id: 'u1', email: 'ana@example.com', role: 'user', emailConfirmed: true };

function runView(
  id: string,
  status: PipelineRunView['status'] = 'processing',
  overrides: Partial<PipelineRunView> = {},
): PipelineRunView {
  return {
    id,
    clipSlug: 'spring-clip',
    status,
    error: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    readyAt: null,
    renditions: [
      {
        name: '360p',
        status: 'processing',
        queuedMs: 500,
        startedAt: '2026-12-19T10:00:00.500Z',
        finishedAt: null,
        durationMs: null,
        outputBytes: null,
        segmentCount: null,
        error: null,
      },
    ],
    masterUrlPath: null,
    expired: false,
    assembling: false,
    ...overrides,
  };
}

interface Routes {
  me?: unknown;
  status?: unknown;
  /** Histórico em `GET /pipeline/runs`. */
  list?: PipelineRunView[];
  post?: unknown;
  runs?: Record<string, unknown>;
}

/** Responde por rota; valores `Error`-like com `code` são rejeitados. */
function serve(routes: Routes) {
  const reply = (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value
      ? Promise.reject(value)
      : Promise.resolve(value);
  mock.apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === '/me') return reply(routes.me ?? me);
    if (path === '/pipeline/status') return reply(routes.status ?? STATUS);
    if (path === '/pipeline/runs')
      return init?.method === 'POST' ? reply(routes.post) : reply({ runs: routes.list ?? [] });
    if (path === '/auth/resend-confirmation') return reply({});
    const id = path.replace('/pipeline/runs/', '');
    if (routes.runs && id in routes.runs) return reply(routes.runs[id]);
    return Promise.reject({ status: 404, code: 'not_found', message: `rota inesperada ${path}` });
  });
}

async function convertButton(index: number): Promise<HTMLElement> {
  const button = (await screen.findAllByRole('button', { name: /^Converter/ }))[index];
  if (!button) throw new Error(`botão Converter ${index} ausente`);
  return button;
}

describe('PipelineDemo', () => {
  beforeEach(() => {
    mock.apiFetch.mockReset();
    toast.toastError.mockReset();
    mock.hasSessionHint.mockReturnValue(true);
    vi.stubEnv('NEXT_PUBLIC_MEDIA_BASE_URL', 'https://m.ex');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('enquanto carrega mostra o spinner com o texto Carregando… para leitor de tela', () => {
    mock.apiFetch.mockReturnValue(new Promise(() => {}));
    render(<PipelineDemo />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Carregando…');
    expect(status.querySelector('.zc-spinner')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('visitante vê a explicação e o link para entrar', async () => {
    mock.hasSessionHint.mockReturnValue(false);
    serve({});
    render(<PipelineDemo />);
    const link = await screen.findByRole('link', { name: 'Entre na sua conta' });
    expect(link.getAttribute('href')).toBe('/entrar?next=/pipeline');
    expect(screen.getByText(/4 qualidades/)).toBeTruthy();
    expect(mock.apiFetch).not.toHaveBeenCalledWith('/me');
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  it('sessão expirada (401) também vê o link para entrar', async () => {
    serve({ me: { status: 401, code: 'unauthenticated', message: 'Entre.' } });
    render(<PipelineDemo />);
    expect(await screen.findByRole('link', { name: 'Entre na sua conta' })).toBeTruthy();
  });

  it('outro erro de carregamento aparece em role=alert', async () => {
    serve({ status: { status: 0, code: 'internal', message: 'Sem rede.' } });
    render(<PipelineDemo />);
    expect((await screen.findByRole('alert')).textContent).toBe('Sem rede.');
  });

  it('e-mail não confirmado pede confirmação e oferece reenvio', async () => {
    serve({ me: { ...me, emailConfirmed: false } });
    render(<PipelineDemo />);
    expect(await screen.findByText('Confirme seu e-mail para converter um clipe.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar e-mail de confirmação' }));
    expect(await screen.findByText('Enviamos um novo link de confirmação.')).toBeTruthy();
    expect(mock.apiFetch).toHaveBeenCalledWith('/auth/resend-confirmation', { method: 'POST' });
  });

  it('falha no reenvio vira toast, não alerta inline', async () => {
    serve({ me: { ...me, emailConfirmed: false } });
    render(<PipelineDemo />);
    const button = await screen.findByRole('button', { name: 'Reenviar e-mail de confirmação' });
    const error = { status: 429, code: 'rate_limited', message: 'Calma.' };
    mock.apiFetch.mockRejectedValueOnce(error);
    fireEvent.click(button);
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith(error));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('confirmado vê os 3 clipes, cada um com o botão Converter', async () => {
    serve({});
    render(<PipelineDemo />);
    expect(await screen.findByText('Sprite Fright (clipe)')).toBeTruthy();
    expect(screen.getByText('Spring (clipe)')).toBeTruthy();
    expect(screen.getByText('Cosmos Laundromat (clipe)')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Converter/ })).toHaveLength(3);
    for (const title of ['Sprite Fright (clipe)', 'Spring (clipe)', 'Cosmos Laundromat (clipe)']) {
      expect(screen.getByRole('button', { name: `Converter ${title}` })).toBeTruthy();
    }
  });

  it('a introdução explica a demonstração', async () => {
    serve({});
    render(<PipelineDemo />);
    expect(await screen.findByText(INTRO)).toBeTruthy();
  });

  it('cada clipe mostra o crédito com link para a obra e para a licença', async () => {
    serve({});
    render(<PipelineDemo />);
    await convertButton(0);
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    const expected: [string, string, string][] = [
      ['Sprite Fright', 'CC BY 1.0', 'https://creativecommons.org/licenses/by/1.0/'],
      ['Spring', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
      ['Cosmos Laundromat', 'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/'],
    ];
    items.forEach((item, i) => {
      const [work, name, url] = expected[i] ?? ['', '', ''];
      const license = within(item).getByRole('link', { name });
      expect(license.getAttribute('href')).toBe(url);
      expect(item.textContent).toContain(
        `Trecho de ${work}, de Blender Foundation (recortado e convertido). Licença ${name}.`,
      );
    });
    const work = screen.getByRole('link', { name: 'Spring' });
    expect(work.getAttribute('href')).toBe('https://cloud.blender.org/spring');
  });

  describe('ao voltar para a aba', () => {
    let visibility: DocumentVisibilityState = 'visible';
    beforeEach(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      });
    });
    afterEach(() => {
      // Volta à propriedade do protótipo.
      delete (document as { visibilityState?: unknown }).visibilityState;
    });
    const statusCalls = () =>
      mock.apiFetch.mock.calls.filter(([path]) => path === '/pipeline/status').length;

    it('aba visível de novo busca o status e atualiza os convertidos de hoje', async () => {
      const routes: Routes = {};
      serve(routes);
      render(<PipelineDemo />);
      await convertButton(0);
      expect(statusCalls()).toBe(1);

      routes.status = { ...STATUS, convertedToday: ['spring-clip'] };
      visibility = 'visible';
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(statusCalls()).toBe(2);
      expect(
        await screen.findByRole('button', { name: 'Spring (clipe): convertido hoje' }),
      ).toBeTruthy();
    });

    it('aba escondida não busca o status', async () => {
      serve({});
      render(<PipelineDemo />);
      await convertButton(0);
      visibility = 'hidden';
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(statusCalls()).toBe(1);
    });

    it('visitante não busca o status ao voltar para a aba', async () => {
      mock.hasSessionHint.mockReturnValue(false);
      serve({});
      render(<PipelineDemo />);
      await screen.findByRole('link', { name: 'Entre na sua conta' });
      visibility = 'visible';
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(statusCalls()).toBe(0);
    });
  });

  it('cada clipe mostra o próprio pôster', async () => {
    serve({});
    const { container } = render(<PipelineDemo />);
    await screen.findByText('Spring (clipe)');
    const posters = [...container.querySelectorAll('.clip-list img')].map((img) =>
      img.getAttribute('src'),
    );
    expect(posters).toEqual([
      'https://m.ex/demo/posters/sprite-fright-clip.jpg',
      'https://m.ex/demo/posters/spring-clip.jpg',
      'https://m.ex/demo/posters/cosmos-laundromat-clip.jpg',
    ]);
  });

  it('trava ativa mostra o aviso exato e nenhum botão', async () => {
    serve({ status: { ...STATUS, locked: true } });
    render(<PipelineDemo />);
    expect(await screen.findByText(LOCK_NOTICE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  it('cota do dia esgotada avisa e não oferece conversão', async () => {
    serve({ status: { ...STATUS, dailyRemaining: 0 } });
    render(<PipelineDemo />);
    expect(await screen.findByText(QUOTA_NOTICE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  it('mostra quantas conversões a conta ainda tem hoje', async () => {
    serve({ status: { ...STATUS, accountRemaining: 2 } });
    render(<PipelineDemo />);
    expect(await screen.findByText('Você ainda tem 2 conversões hoje.')).toBeTruthy();
  });

  it('conta sem conversões no dia mostra o aviso próprio e nenhum botão', async () => {
    serve({ status: { ...STATUS, accountRemaining: 0 } });
    render(<PipelineDemo />);
    expect(await screen.findByText(ACCOUNT_NOTICE)).toBeTruthy();
    expect(screen.queryByText(QUOTA_NOTICE)).toBeNull();
    expect(screen.queryByText(/Você ainda tem/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  it('clipe convertido hoje mostra "Convertido hoje" com o botão desativado', async () => {
    serve({ status: { ...STATUS, convertedToday: ['spring-clip'] } });
    render(<PipelineDemo />);
    const done = await screen.findByRole('button', { name: 'Spring (clipe): convertido hoje' });
    expect(done.textContent).toBe('Convertido hoje');
    expect((done as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByRole('button', { name: /^Converter/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Converter Spring (clipe)' })).toBeNull();
  });

  it('retoma o run atual ao abrir a página e mostra a conversão em vez da escolha', async () => {
    serve({ list: [runView('r0')], runs: { r0: runView('r0') } });
    render(<PipelineDemo />);
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    // O polling começa num efeito passivo, que pode rodar depois do commit que mostra a linha.
    await waitFor(() => expect(mock.apiFetch).toHaveBeenCalledWith('/pipeline/runs/r0'));
    expect(screen.queryByText('Sprite Fright (clipe)')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  it('run concluído volta a mostrar a escolha dos clipes', async () => {
    serve({ list: [runView('r0', 'ready')], runs: { r0: runView('r0', 'ready') } });
    render(<PipelineDemo />);
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Converter/ })).toHaveLength(3);
  });

  it('run que falha pela trava busca o status de novo e mostra o aviso de trava', async () => {
    let status = STATUS;
    const runs: Record<string, unknown> = { r0: runView('r0') };
    mock.apiFetch.mockImplementation((path: string) => {
      if (path === '/me') return Promise.resolve(me);
      if (path === '/pipeline/status') return Promise.resolve(status);
      if (path === '/pipeline/runs') return Promise.resolve({ runs: [runView('r0')] });
      return Promise.resolve(runs[path.replace('/pipeline/runs/', '')]);
    });
    render(<PipelineDemo />);
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    expect(screen.queryByText(LOCK_NOTICE)).toBeNull();
    status = { ...STATUS, locked: true };
    runs.r0 = { ...runView('r0', 'failed'), error: 'Demonstração pausada pela trava de custo.' };
    expect(await screen.findByText(LOCK_NOTICE, {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
    expect(mock.apiFetch.mock.calls.filter(([p]) => p === '/pipeline/status')).toHaveLength(2);
  });

  it('acompanhamento que desistiu oferece "Tentar de novo"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      serve({
        list: [runView('r0')],
        runs: { r0: { status: 503, code: 'internal', message: 'Fora do ar.' } },
      });
      render(<PipelineDemo />);
      expect((await screen.findByRole('alert')).textContent).toBe('Fora do ar.');
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(11 * 60_000);
      });
      const retry = screen.getByRole('button', { name: 'Tentar de novo' });
      const before = mock.apiFetch.mock.calls.length;
      serve({ list: [runView('r0')], runs: { r0: runView('r0') } });
      fireEvent.click(retry);
      expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
      expect(mock.apiFetch.mock.calls.length).toBeGreaterThan(before);
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('converter cria o run e passa a acompanhá-lo', async () => {
    serve({ post: { runId: 'r1' }, runs: { r1: runView('r1') } });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(1));
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    expect(mock.apiFetch).toHaveBeenCalledWith('/pipeline/runs', {
      method: 'POST',
      json: { clipSlug: 'spring-clip' },
    });
    expect(mock.apiFetch).toHaveBeenCalledWith('/pipeline/runs/r1');
  });

  it('a última conversão do dia passa a mostrar o aviso de cota', async () => {
    serve({
      status: { ...STATUS, dailyRemaining: 1 },
      post: { runId: 'r1' },
      runs: { r1: runView('r1') },
    });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(0));
    expect(await screen.findByText(QUOTA_NOTICE)).toBeTruthy();
  });

  it('converter desconta uma conversão da conta', async () => {
    serve({ post: { runId: 'r1' }, runs: { r1: runView('r1') } });
    render(<PipelineDemo />);
    expect(await screen.findByText('Você ainda tem 3 conversões hoje.')).toBeTruthy();
    fireEvent.click(await convertButton(0));
    expect(await screen.findByText('Você ainda tem 2 conversões hoje.')).toBeTruthy();
  });

  it('run criado que já chega pronto na primeira consulta marca o clipe como convertido', async () => {
    const routes: Routes = { post: { runId: 'r1' }, runs: { r1: runView('r1', 'ready') } };
    serve(routes);
    render(<PipelineDemo />);
    const button = await convertButton(1);
    // Daqui em diante o servidor já conta o run criado.
    routes.status = { ...STATUS, accountRemaining: 2, convertedToday: ['spring-clip'] };
    fireEvent.click(button);
    expect(
      await screen.findByRole('button', { name: 'Spring (clipe): convertido hoje' }),
    ).toBeTruthy();
  });

  it('a última conversão da conta passa a mostrar o aviso da conta', async () => {
    serve({
      status: { ...STATUS, accountRemaining: 1 },
      post: { runId: 'r1' },
      runs: { r1: runView('r1') },
    });
    render(<PipelineDemo />);
    expect(await screen.findByText('Você ainda tem 1 conversão hoje.')).toBeTruthy();
    fireEvent.click(await convertButton(0));
    expect(await screen.findByText(ACCOUNT_NOTICE)).toBeTruthy();
    expect(screen.queryByText(QUOTA_NOTICE)).toBeNull();
  });

  it('run que fica pronto marca o clipe como convertido hoje', async () => {
    const runs: Record<string, unknown> = { r1: runView('r1') };
    let statusCalls = 0;
    mock.apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/me') return Promise.resolve(me);
      // A consulta depois do run falha: a marcação vem do próprio run pronto.
      if (path === '/pipeline/status')
        return ++statusCalls === 1
          ? Promise.resolve(STATUS)
          : Promise.reject({ status: 0, code: 'internal', message: 'Sem rede.' });
      if (path === '/pipeline/runs')
        return Promise.resolve(init?.method === 'POST' ? { runId: 'r1' } : { runs: [] });
      return Promise.resolve(runs[path.replace('/pipeline/runs/', '')]);
    });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(1));
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    runs.r1 = runView('r1', 'ready');
    expect(
      await screen.findByRole(
        'button',
        { name: 'Spring (clipe): convertido hoje' },
        { timeout: 3000 },
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Converter/ })).toHaveLength(2);
    expect(statusCalls).toBe(2);
  });

  it('POST 409 passa a acompanhar o runId devolvido', async () => {
    serve({
      post: { status: 409, code: 'run_in_progress', message: 'Em andamento.', runId: 'r9' },
      runs: { r9: runView('r9') },
    });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(0));
    await waitFor(() => expect(mock.apiFetch).toHaveBeenCalledWith('/pipeline/runs/r9'));
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('trava acionada no POST mostra o aviso de trava', async () => {
    serve({ post: { status: 423, code: 'cost_lock', message: 'Pausada.' } });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(0));
    expect(await screen.findByText(LOCK_NOTICE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  it('cota esgotada no POST mostra o aviso de cota', async () => {
    serve({ post: { status: 429, code: 'daily_quota', message: 'Acabou.' } });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(0));
    expect(await screen.findByText(QUOTA_NOTICE)).toBeTruthy();
  });

  it('limite da conta atingido no POST mostra o aviso da conta', async () => {
    serve({ post: { status: 429, code: 'account_daily_quota', message: 'Acabou.' } });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(0));
    expect(await screen.findByText(ACCOUNT_NOTICE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clipe já convertido no POST passa a mostrar "Convertido hoje"', async () => {
    serve({ post: { status: 409, code: 'clip_already_converted', message: 'Já convertido.' } });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(2));
    const done = await screen.findByRole('button', {
      name: 'Cosmos Laundromat (clipe): convertido hoje',
    });
    expect((done as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByRole('button', { name: /^Converter/ })).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('outro erro no POST vira toast, não alerta inline, e libera os botões', async () => {
    const error = { status: 502, code: 'worker_unavailable', message: 'Conversor fora do ar.' };
    serve({ post: error });
    render(<PipelineDemo />);
    fireEvent.click(await convertButton(0));
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith(error));
    expect(screen.queryByRole('alert')).toBeNull();
    for (const button of screen.getAllByRole('button', { name: /^Converter/ })) {
      expect((button as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it('erro ao acompanhar o run aparece em role=alert', async () => {
    serve({
      list: [runView('r0')],
      runs: { r0: { status: 404, code: 'not_found', message: 'Conversão não encontrada.' } },
    });
    render(<PipelineDemo />);
    expect((await screen.findByRole('alert')).textContent).toBe('Conversão não encontrada.');
  });

  it('a região viva do estado existe antes do run e anuncia o primeiro estado', async () => {
    serve({ post: { runId: 'r1' }, runs: { r1: runView('r1', 'queued') } });
    render(<PipelineDemo />);
    await convertButton(0);
    const live = screen.getByRole('status');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('');
    fireEvent.click(await convertButton(0));
    await waitFor(() => expect(live.textContent).toBe('Estado da conversão: Na fila'));
    expect(screen.getByRole('status')).toBe(live);
  });

  it('409 do mesmo run depois de um erro retoma o acompanhamento', async () => {
    const runs: Record<string, unknown> = {
      r0: { status: 404, code: 'not_found', message: 'Conversão não encontrada.' },
    };
    serve({
      list: [runView('r0')],
      runs,
      post: { status: 409, code: 'run_in_progress', message: 'Em andamento.', runId: 'r0' },
    });
    render(<PipelineDemo />);
    expect((await screen.findByRole('alert')).textContent).toBe('Conversão não encontrada.');
    runs.r0 = runView('r0');
    fireEvent.click(await convertButton(0));
    expect(await screen.findByRole('rowheader', { name: '360p' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sessão expirada durante o acompanhamento leva ao link para entrar', async () => {
    serve({
      list: [runView('r0')],
      runs: { r0: { status: 401, code: 'unauthenticated', message: 'Entre.' } },
    });
    render(<PipelineDemo />);
    const link = await screen.findByRole('link', { name: 'Entre na sua conta' });
    expect(link.getAttribute('href')).toBe('/entrar?next=/pipeline');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
  });

  describe('histórico "Suas conversões"', () => {
    const at = (iso: string) => runTime(new Date(iso), new Date());
    const ready = (id: string, clipSlug: string, createdAt: string, expired = false) =>
      runView(id, 'ready', {
        clipSlug,
        createdAt,
        readyAt: createdAt,
        expired,
        masterUrlPath: expired ? null : `m/demo-${id}/master.m3u8`,
        renditions: [],
      });
    const history = () => within(screen.getByRole('region', { name: 'Suas conversões' }));
    const items = () => history().getAllByRole('button');
    const listCalls = () =>
      mock.apiFetch.mock.calls.filter(([path, init]) => path === '/pipeline/runs' && !init).length;

    const R2 = ready('r2', 'sprite-fright-clip', '2026-12-19T12:30:00.000Z');
    const R1 = runView('r1', 'failed', {
      clipSlug: 'spring-clip',
      createdAt: '2026-12-19T11:15:00.000Z',
      error: 'tempo esgotado',
    });
    const R0 = ready('r0', 'cosmos-laundromat-clip', '2026-12-18T20:05:00.000Z', true);

    it('sem conversões nas últimas 24 h, a seção não aparece', async () => {
      serve({});
      render(<PipelineDemo />);
      await convertButton(0);
      expect(screen.queryByRole('region', { name: 'Suas conversões' })).toBeNull();
    });

    it('lista clipe, horário e estado de cada run; o mais recente vem selecionado', async () => {
      serve({ list: [R2, R1, R0] });
      render(<PipelineDemo />);
      expect(await screen.findByRole('heading', { name: 'Suas conversões' })).toBeTruthy();
      expect(items().map((b) => b.textContent)).toEqual([
        `Sprite Fright (clipe) · ${at(R2.createdAt)} · Pronto`,
        `Spring (clipe) · ${at(R1.createdAt)} · Falhou`,
        `Cosmos Laundromat (clipe) · ${at(R0.createdAt)} · Expirado`,
      ]);
      expect(items().map((b) => b.getAttribute('aria-current'))).toEqual(['true', null, null]);
      expect(screen.getByRole('heading', { level: 2, name: 'Sprite Fright (clipe)' })).toBeTruthy();
      expect(screen.getByTestId('player')).toBeTruthy();
      // Runs finais vêm prontos da lista: nada a acompanhar.
      expect(mock.apiFetch.mock.calls.some(([path]) => path.startsWith('/pipeline/runs/'))).toBe(
        false,
      );
    });

    it('escolher um item troca o raio-x e o player e marca o item escolhido', async () => {
      serve({ list: [R2, R1, R0] });
      render(<PipelineDemo />);
      await screen.findByRole('heading', { name: 'Suas conversões' });
      fireEvent.click(items()[1]!);
      expect(screen.getByRole('heading', { level: 2, name: 'Spring (clipe)' })).toBeTruthy();
      expect(screen.queryByTestId('player')).toBeNull();
      expect(screen.getByRole('alert').textContent).toBe('tempo esgotado');
      expect(screen.getByRole('status').textContent).toBe('Estado da conversão: Falhou');
      expect(items().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true', null]);

      fireEvent.click(items()[2]!);
      expect(
        screen.getByRole('heading', { level: 2, name: 'Cosmos Laundromat (clipe)' }),
      ).toBeTruthy();
      expect(
        screen.getByText('O vídeo convertido foi apagado; converta de novo para assistir.'),
      ).toBeTruthy();
      expect(screen.queryByTestId('player')).toBeNull();
    });

    it('run criado entra no topo da lista e fica selecionado', async () => {
      serve({
        list: [R2],
        post: { runId: 'r3' },
        runs: { r3: runView('r3', 'processing', { clipSlug: 'spring-clip' }) },
      });
      render(<PipelineDemo />);
      fireEvent.click(await screen.findByRole('button', { name: 'Converter Spring (clipe)' }));
      await waitFor(() => expect(items()).toHaveLength(2));
      expect(items()[0]!.textContent).toMatch(/^Spring \(clipe\) · .* · Convertendo$/);
      expect(items().map((b) => b.getAttribute('aria-current'))).toEqual(['true', null]);
      expect(screen.getByRole('heading', { level: 2, name: 'Spring (clipe)' })).toBeTruthy();
      // A escolha some enquanto a conversão roda; o histórico continua.
      expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
    });

    it('com um run ativo, ver um antigo mantém o acompanhamento; ao terminar, a lista é atualizada', async () => {
      const active = runView('r3', 'processing', { clipSlug: 'spring-clip' });
      const routes: Routes = { list: [active, R2], runs: { r3: active } };
      serve(routes);
      render(<PipelineDemo />);
      await screen.findByRole('heading', { name: 'Suas conversões' });
      fireEvent.click(items()[1]!);
      expect(screen.getByRole('heading', { level: 2, name: 'Sprite Fright (clipe)' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Converter/ })).toBeNull();
      expect(listCalls()).toBe(1);

      const done = ready('r3', 'spring-clip', active.createdAt);
      routes.runs = { r3: done };
      routes.list = [done, R2];
      expect(
        await history().findByRole(
          'button',
          { name: `Spring (clipe) · ${at(done.createdAt)} · Pronto` },
          { timeout: 3000 },
        ),
      ).toBeTruthy();
      await waitFor(() => expect(listCalls()).toBe(2));
      // O item escolhido continua o mesmo; a escolha de clipes volta.
      expect(items().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true']);
      expect(screen.getAllByRole('button', { name: /^Converter/ }).length).toBeGreaterThan(0);
    });

    it('uma resposta atrasada do histórico não tira da lista o run criado depois', async () => {
      const active = runView('r3', 'processing', { clipSlug: 'spring-clip' });
      const routes: Routes = { list: [active, R2], runs: { r3: active }, post: { runId: 'r4' } };
      serve(routes);
      const served = mock.apiFetch.getMockImplementation()!;
      let releaseLate: () => void = () => undefined;
      let listCall = 0;
      mock.apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
        if (path !== '/pipeline/runs' || init?.method === 'POST') return served(path, init);
        listCall += 1;
        if (listCall !== 2) return served(path, init);
        // A consulta disparada pelo fim do r3 só responde depois do run novo, sem ele.
        const stale = { runs: [ready('r3', 'spring-clip', active.createdAt), R2] };
        return new Promise((resolve) => (releaseLate = () => resolve(stale)));
      });
      render(<PipelineDemo />);
      await screen.findByRole('heading', { name: 'Suas conversões' });

      routes.runs = { r3: ready('r3', 'spring-clip', active.createdAt) };
      await waitFor(() => expect(listCall).toBe(2), { timeout: 3000 });
      const fresh = runView('r4', 'processing', {
        clipSlug: 'cosmos-laundromat-clip',
        createdAt: '2026-12-19T12:00:00.000Z',
      });
      routes.runs = { r4: fresh };
      fireEvent.click(
        await screen.findByRole('button', { name: 'Converter Cosmos Laundromat (clipe)' }),
      );
      await waitFor(() => expect(items()).toHaveLength(3));

      await act(async () => releaseLate());
      expect(items()).toHaveLength(3);
      expect(items()[0]!.textContent).toMatch(/^Cosmos Laundromat \(clipe\) · .* · Convertendo$/);
      expect(items()[0]!.getAttribute('aria-current')).toBe('true');
    });
  });
});
