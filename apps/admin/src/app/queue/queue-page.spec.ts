import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { screen, within } from '@testing-library/dom';
import type { AdminRunList, AdminRunView, PipelineRenditionView } from '@zerocast/contracts';
import { ApiClient, ApiError } from '../core/api';
import { loginUrl } from '../core/auth-failure';
import { ACTIVE_INTERVAL_MS, IDLE_INTERVAL_MS } from '../core/live-poll';
import { leaveTo } from '../core/navigation';
import { QueuePage } from './queue-page';

// jsdom não deixa trocar window.location: a saída para o login passa por leaveTo.
vi.mock('../core/navigation', () => ({ leaveTo: vi.fn() }));

const rendition = (
  name: PipelineRenditionView['name'],
  status: PipelineRenditionView['status'],
): PipelineRenditionView => ({
  name,
  status,
  queuedMs: null,
  startedAt: null,
  finishedAt: null,
  durationMs: null,
  outputBytes: null,
  segmentCount: null,
  error: null,
});

function run(patch: Partial<AdminRunView> = {}): AdminRunView {
  return {
    id: 'r1',
    clipSlug: 'spring-clip',
    status: 'ready',
    error: null,
    createdAt: '2026-12-29T10:15:00.000Z',
    readyAt: '2026-12-29T10:16:00.000Z',
    renditions: [
      rendition('360p', 'done'),
      rendition('480p', 'done'),
      rendition('720p', 'done'),
      rendition('1080p', 'failed'),
    ],
    masterUrlPath: 'm/demo-r1/master.m3u8',
    expired: false,
    assembling: false,
    accountEmail: 'r*****@gmail.com',
    ...patch,
  };
}

const localDateTime = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(iso),
  );

describe('QueuePage', () => {
  let get: ReturnType<typeof vi.fn>;

  async function render() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: { get } }],
    });
    const fixture = TestBed.createComponent(QueuePage);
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

  const list = (...runs: AdminRunView[]): AdminRunList => ({ runs });

  beforeEach(() => {
    vi.clearAllMocks();
    get = vi.fn();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('mostra o carregamento enquanto a lista não chega', async () => {
    get.mockReturnValue(new Promise(() => undefined));
    await render();

    expect(document.querySelector('.zc-loading[role="status"] .zc-spinner')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/admin/runs');
  });

  it('tabela: e-mail exatamente como veio, título do catálogo, status, n/4, hora e falha', async () => {
    get.mockResolvedValue(
      list(
        run(),
        run({
          id: 'r2',
          clipSlug: 'clipe-que-sumiu',
          status: 'failed',
          error: 'Tempo esgotado.',
          accountEmail: 'ana@example.com',
          readyAt: null,
          masterUrlPath: null,
          renditions: [
            rendition('360p', 'failed'),
            rendition('480p', 'failed'),
            rendition('720p', 'failed'),
            rendition('1080p', 'failed'),
          ],
        }),
      ),
    );
    await render();

    const table = document.querySelector('table.zc-table') as HTMLTableElement;
    const headers = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(headers).toEqual(['Conta', 'Clipe', 'Status', 'Qualidades', 'Criado em', 'Falha']);

    const [first, second] = [...table.querySelectorAll('tbody tr')] as [HTMLElement, HTMLElement];
    const cells = (row: HTMLElement) =>
      [...row.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim());

    expect(cells(first)).toEqual([
      'r*****@gmail.com',
      'Spring (clipe)',
      '',
      '3/4',
      localDateTime('2026-12-29T10:15:00.000Z'),
      '—',
    ]);
    const status = first.querySelector('zc-status') as HTMLElement;
    expect(status.getAttribute('status')).toBe('ready');
    expect(status.getAttribute('label')).toBe('Pronto (3 de 4 qualidades)');
    expect(status.hasAttribute('started-at')).toBe(false);

    // Slug fora do catálogo: mostra o próprio slug.
    expect(cells(second)).toEqual([
      'ana@example.com',
      'clipe-que-sumiu',
      '',
      '0/4',
      localDateTime('2026-12-29T10:15:00.000Z'),
      'Tempo esgotado.',
    ]);
    expect(second.querySelector('zc-status')?.getAttribute('label')).toBe('Falhou');
  });

  it('cada linha leva ao raio-x do run', async () => {
    get.mockResolvedValue(list(run({ id: 'abc-123' })));
    await render();

    const link = within(document.querySelector('tbody tr') as HTMLElement).getByRole('link');
    expect(link.getAttribute('href')).toBe('/fila/abc-123');
  });

  it('run ativo mostra o cronômetro desde a criação', async () => {
    get.mockResolvedValue(
      list(
        run({
          status: 'processing',
          readyAt: null,
          renditions: [rendition('360p', 'processing')],
        }),
      ),
    );
    await render();

    const status = document.querySelector('zc-status') as HTMLElement;
    expect(status.getAttribute('status')).toBe('processing');
    expect(status.getAttribute('label')).toBe('Convertendo');
    expect(status.getAttribute('started-at')).toBe('2026-12-29T10:15:00.000Z');
  });

  it('lista vazia mostra o texto', async () => {
    get.mockResolvedValue(list());
    await render();

    expect(screen.getByText('Nenhuma conversão nas últimas 24 horas.')).toBeTruthy();
    expect(document.querySelector('table')).toBeNull();
  });

  it('com run ativo, atualiza a cada 1500 ms; sem run ativo, a cada 30 s', async () => {
    vi.useFakeTimers();
    get
      .mockResolvedValueOnce(list(run({ status: 'queued', readyAt: null })))
      .mockResolvedValue(list(run()));
    const fixture = await render();
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    fixture.detectChanges();
    expect(document.querySelector('zc-status')?.getAttribute('status')).toBe('ready');

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('ao sair da tela, para de buscar', async () => {
    vi.useFakeTimers();
    get.mockResolvedValue(list(run({ status: 'processing', readyAt: null })));
    const fixture = await render();
    await vi.advanceTimersByTimeAsync(0);

    fixture.destroy();
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('falha ao carregar mostra a mensagem e "Tentar novamente" refaz a busca', async () => {
    get
      .mockRejectedValueOnce(new ApiError(500, 'unknown', 'Erro no servidor.'))
      .mockResolvedValue(list(run()));
    const fixture = await render();

    expect(screen.getByRole('alert').textContent).toContain('Erro no servidor.');
    screen.getByRole('button', { name: 'Tentar novamente' }).click();
    await fixture.whenStable();

    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('r*****@gmail.com')).toBeTruthy();
  });

  it('falha numa atualização mantém a lista e mostra o aviso', async () => {
    vi.useFakeTimers();
    get
      .mockResolvedValueOnce(list(run({ status: 'processing', readyAt: null })))
      .mockRejectedValueOnce(new ApiError(0, 'unknown', 'Sem conexão.'));
    const fixture = await render();
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    fixture.detectChanges();

    expect(screen.getByRole('alert').textContent).toContain('Sem conexão.');
    expect(screen.getByText('r*****@gmail.com')).toBeTruthy();
  });
  describe('sessão perdida no meio do ciclo', () => {
    it('401: para de buscar e sai para o login com o deep link', async () => {
      vi.useFakeTimers();
      get
        .mockResolvedValueOnce(list(run({ status: 'processing', readyAt: null })))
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
        .mockResolvedValueOnce(list(run({ status: 'processing', readyAt: null })))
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
