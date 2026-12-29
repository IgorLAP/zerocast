import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { screen, within } from '@testing-library/dom';
import type { AdminRunView, PipelineRenditionView } from '@zerocast/contracts';
import { ApiClient, ApiError } from '../core/api';
import { loginUrl } from '../core/auth-failure';
import { ACTIVE_INTERVAL_MS, IDLE_INTERVAL_MS } from '../core/live-poll';
import { leaveTo } from '../core/navigation';
import { RunXrayPage } from './run-xray-page';

// jsdom não deixa trocar window.location: a saída para o login passa por leaveTo.
vi.mock('../core/navigation', () => ({ leaveTo: vi.fn() }));

const NAMES = ['360p', '480p', '720p', '1080p'] as const;

function rendition(
  name: PipelineRenditionView['name'],
  over: Partial<PipelineRenditionView> = {},
): PipelineRenditionView {
  return {
    name,
    status: 'done',
    queuedMs: 800,
    startedAt: '2026-12-19T10:00:00.800Z',
    finishedAt: '2026-12-19T10:00:13.100Z',
    durationMs: 12_300,
    outputBytes: 2_400_000,
    segmentCount: 8,
    error: null,
    ...over,
  };
}

function run(over: Partial<AdminRunView> = {}): AdminRunView {
  return {
    id: 'r1',
    clipSlug: 'spring-clip',
    status: 'ready',
    error: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    readyAt: '2026-12-19T10:00:42.500Z',
    renditions: NAMES.map((n) => rendition(n)),
    masterUrlPath: 'm/demo-r1/master.m3u8',
    expired: false,
    assembling: false,
    accountEmail: 'r*****@gmail.com',
    ...over,
  };
}

const processing = () =>
  run({
    status: 'processing',
    readyAt: null,
    masterUrlPath: null,
    renditions: [
      rendition('360p'),
      rendition('480p', {
        status: 'processing',
        startedAt: '2026-12-19T10:00:01.000Z',
        finishedAt: null,
        durationMs: null,
        outputBytes: null,
        segmentCount: null,
      }),
      rendition('720p', {
        status: 'queued',
        queuedMs: null,
        startedAt: null,
        finishedAt: null,
        durationMs: null,
        outputBytes: null,
        segmentCount: null,
      }),
    ],
  });

function rowOf(name: string): HTMLElement {
  return screen.getByRole('rowheader', { name }).closest('tr') as HTMLElement;
}

describe('RunXrayPage', () => {
  let get: ReturnType<typeof vi.fn>;

  async function render(id = 'r1') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: { get } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id }) } },
        },
      ],
    });
    const fixture = TestBed.createComponent(RunXrayPage);
    document.body.append(fixture.nativeElement as HTMLElement);
    // Com timers falsos o `whenStable` não termina: avança o relógio e desenha à mão.
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
    } else {
      await fixture.whenStable();
    }
    return fixture;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    get = vi.fn();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('busca o run pelo id da rota e mostra o carregamento', async () => {
    get.mockReturnValue(new Promise(() => undefined));
    await render('a b/c');

    expect(get).toHaveBeenCalledWith('/admin/runs/a%20b%2Fc');
    expect(document.querySelector('.zc-loading[role="status"] .zc-spinner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voltar para a fila' }).getAttribute('href')).toBe(
      '/fila',
    );
  });

  it('pronto: título, conta, estado, tabela por qualidade, linha do tempo e tempo total', async () => {
    get.mockResolvedValue(run());
    await render();

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Fila');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Spring (clipe)');
    expect(screen.getByText('Conta: r*****@gmail.com')).toBeTruthy();
    expect(screen.getByText('Estado: Pronto')).toBeTruthy();

    const headers = [...document.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(headers).toEqual([
      'Qualidade',
      'Estado',
      'Na fila',
      'Conversão',
      'Tamanho',
      'Segmentos',
    ]);
    const row = rowOf('360p');
    const status = row.querySelector('zc-status') as HTMLElement;
    expect(status.getAttribute('status')).toBe('done');
    expect(status.getAttribute('label')).toBe('Concluída');
    expect(within(row).getByText('0,8 s')).toBeTruthy();
    expect(within(row).getByText('12,3 s')).toBeTruthy();
    expect(within(row).getByText('2,4 MB')).toBeTruthy();
    expect(within(row).getByText('8')).toBeTruthy();

    const steps = [...document.querySelectorAll('ol[aria-label="Linha do tempo"] li')].map((li) =>
      li.textContent?.trim(),
    );
    expect(steps).toEqual([
      'Criado: 0 s',
      'Primeira qualidade iniciada: 0,8 s',
      'Última qualidade concluída: 13,1 s',
      'Pronto: 42,5 s',
    ]);
    expect(screen.getByText('Tempo total: 42,5 s')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('em andamento: cronômetro na qualidade convertendo e no tempo total, "—" no que falta', async () => {
    get.mockResolvedValue(processing());
    await render();

    expect(screen.getByText('Estado: Convertendo')).toBeTruthy();
    const timer = rowOf('480p').querySelectorAll('zc-status')[1] as HTMLElement;
    expect(timer.getAttribute('status')).toBe('processing');
    expect(timer.getAttribute('started-at')).toBe('2026-12-19T10:00:01.000Z');
    expect(timer.hasAttribute('finished-at')).toBe(false);
    expect(within(rowOf('480p')).getByText('em andamento').className).toBe('zc-visually-hidden');

    // Concluída: duração medida, sem cronômetro. Na fila: tudo "—".
    expect(rowOf('360p').querySelectorAll('zc-status')).toHaveLength(1);
    const queued = [...rowOf('720p').querySelectorAll('td')].map((td) => td.textContent?.trim());
    expect(queued.slice(1)).toEqual(['—', '—', '—', '—']);

    const total = screen.getByText(/Tempo total/);
    expect(total.querySelector('zc-status')?.getAttribute('started-at')).toBe(
      '2026-12-19T10:00:00.000Z',
    );
  });

  it('falhou: mostra o erro do run e o motivo da qualidade', async () => {
    get.mockResolvedValue(
      run({
        status: 'failed',
        error: 'Tempo esgotado.',
        readyAt: null,
        masterUrlPath: null,
        renditions: [rendition('360p', { status: 'failed', error: 'ffmpeg saiu com 1' })],
      }),
    );
    await render();

    expect(screen.getByRole('alert').textContent).toContain('Tempo esgotado.');
    expect(within(rowOf('360p')).getByText('ffmpeg saiu com 1')).toBeTruthy();
    expect(screen.queryByText(/Tempo total/)).toBeNull();
  });

  it('falhou sem mensagem usa o texto padrão; slug desconhecido vira o título', async () => {
    get.mockResolvedValue(
      run({ status: 'failed', error: null, readyAt: null, clipSlug: 'clipe-antigo' }),
    );
    await render();

    expect(screen.getByRole('alert').textContent).toContain('A conversão falhou.');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('clipe-antigo');
  });

  it('pronto expirado mostra o aviso', async () => {
    get.mockResolvedValue(run({ expired: true, masterUrlPath: null }));
    await render();

    expect(
      screen.getByText('O vídeo convertido foi apagado; converta de novo para assistir.'),
    ).toBeTruthy();
  });

  it('404 mostra "Conversão não encontrada." e não busca de novo', async () => {
    vi.useFakeTimers();
    get.mockRejectedValue(new ApiError(404, 'not_found', 'Não encontrado.'));
    const fixture = await render('nada');
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(screen.getByText('Conversão não encontrada.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS * 2);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('enquanto ativo atualiza a cada 1500 ms; ao terminar, para', async () => {
    vi.useFakeTimers();
    get.mockResolvedValueOnce(processing()).mockResolvedValue(run());
    const fixture = await render();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    fixture.detectChanges();
    expect(screen.getByText('Estado: Pronto')).toBeTruthy();

    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS * 2);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('ao sair da tela, para de buscar', async () => {
    vi.useFakeTimers();
    get.mockResolvedValue(processing());
    const fixture = await render();
    await vi.advanceTimersByTimeAsync(0);

    fixture.destroy();
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('falha ao carregar mostra a mensagem e "Tentar novamente" refaz a busca', async () => {
    get
      .mockRejectedValueOnce(new ApiError(500, 'unknown', 'Erro no servidor.'))
      .mockResolvedValue(run());
    const fixture = await render();

    expect(screen.getByRole('alert').textContent).toContain('Erro no servidor.');
    screen.getByRole('button', { name: 'Tentar novamente' }).click();
    await fixture.whenStable();

    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Estado: Pronto')).toBeTruthy();
  });
  describe('sessão perdida no meio do ciclo', () => {
    it('401: para de buscar e sai para o login com o deep link', async () => {
      vi.useFakeTimers();
      get
        .mockResolvedValueOnce(processing())
        .mockRejectedValue(new ApiError(401, 'unauthenticated', 'Entre.'));
      const fixture = await render();
      await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
      fixture.detectChanges();

      expect(get).toHaveBeenCalledTimes(2);
      expect(leaveTo).toHaveBeenCalledWith(loginUrl('/'));
      expect(screen.queryByRole('alert')).toBeNull();
      await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS * 2);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('403 (saiu do modo demonstração): para de buscar e vai para /ativar, sem o aviso de erro', async () => {
      vi.useFakeTimers();
      get
        .mockResolvedValueOnce(processing())
        .mockRejectedValue(
          new ApiError(403, 'forbidden', 'Ação disponível apenas para o administrador.'),
        );
      const fixture = await render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
      fixture.detectChanges();

      expect(navigate).toHaveBeenCalledWith('/ativar');
      expect(leaveTo).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
      await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS * 2);
      expect(get).toHaveBeenCalledTimes(2);
    });
  });
});
