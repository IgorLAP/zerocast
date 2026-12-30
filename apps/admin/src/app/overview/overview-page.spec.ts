import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { screen } from '@testing-library/dom';
import type { AdminOverview, Me } from '@zerocast/contracts';
import { ApiClient, ApiError } from '../core/api';
import { loginUrl } from '../core/auth-failure';
import { ACTIVE_INTERVAL_MS, IDLE_INTERVAL_MS } from '../core/live-poll';
import { leaveTo } from '../core/navigation';
import { SessionService } from '../core/session';
import { toastError } from '../core/toast';
import { OverviewPage } from './overview-page';

// jsdom não deixa trocar window.location: a saída para o login passa por leaveTo.
vi.mock('../core/navigation', () => ({ leaveTo: vi.fn() }));

vi.mock('../core/toast', () => ({ toastError: vi.fn() }));

const HINT = 'Ação disponível apenas para o administrador. Este é um modo demonstração.';

const unlocked: AdminOverview['lock'] = {
  locked: false,
  reason: null,
  lockedAt: null,
  releasedAt: null,
  consecutiveFailures: 0,
};

function overview(patch: Partial<AdminOverview> = {}): AdminOverview {
  return {
    usage: [
      {
        metric: 'lambdaRequests',
        value: 850_000,
        limit: 1_000_000,
        percent: 85,
        takenAt: '2026-12-29T10:00:00.000Z',
      },
      {
        metric: 'r2StorageGb',
        value: 1.2,
        limit: 10,
        percent: 12,
        takenAt: '2026-12-29T11:00:00.000Z',
      },
    ],
    lock: unlocked,
    runs: { active: 2, today: 7 },
    ...patch,
  };
}

const locked: AdminOverview['lock'] = {
  locked: true,
  reason: 'lambdaRequests em 85,0%',
  lockedAt: '2026-12-29T09:30:00.000Z',
  releasedAt: null,
  consecutiveFailures: 3,
};

const localTime = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(iso),
  );

describe('OverviewPage', () => {
  let get: ReturnType<typeof vi.fn>;
  let post: ReturnType<typeof vi.fn>;

  async function render(role: Me['role'] = 'admin') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: { get, post } },
        {
          provide: SessionService,
          useValue: {
            canWrite: signal(role === 'admin'),
            isDemo: signal(role === 'demo_admin'),
            clear: vi.fn(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(OverviewPage);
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

  /** O `<zc-confirm>` não é definido no jsdom: o teste decide a resposta do diálogo. */
  function answerConfirm(confirmed: boolean) {
    const confirm = document.querySelector('zc-confirm') as HTMLElement & {
      open: () => Promise<boolean>;
    };
    confirm.open = vi.fn().mockResolvedValue(confirmed);
    return confirm;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    get = vi.fn();
    post = vi.fn();
    // No jsdom o `<zc-confirm>` nunca é definido: por padrão, finge que já foi.
    vi.spyOn(customElements, 'whenDefined').mockResolvedValue(HTMLElement);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('mostra o carregamento enquanto o overview não chega', async () => {
    get.mockReturnValue(new Promise(() => undefined));
    await render();

    const loading = document.querySelector('.zc-loading[role="status"]');
    expect(loading?.querySelector('.zc-spinner')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/admin/overview');
  });

  it('consumo do mês: rótulo, meter, percentual em texto, destaque a partir de 80% e última medição', async () => {
    get.mockResolvedValue(overview());
    await render();

    const lambda = screen.getByText('Requisições da Lambda').closest('li') as HTMLElement;
    const meter = lambda.querySelector('meter') as HTMLMeterElement;
    expect(meter.value).toBe(85);
    expect(meter.min).toBe(0);
    expect(meter.max).toBe(100);
    expect(meter.low).toBe(80);
    expect(meter.high).toBe(80);
    expect(meter.optimum).toBe(0);
    expect(lambda.textContent).toContain('85,0% de 1.000.000');
    expect(lambda.classList).toContain('admin-usage--alert');

    const r2 = screen.getByText('Armazenamento do R2 (GB)').closest('li') as HTMLElement;
    expect(r2.textContent).toContain('12,0% de 10');
    expect(r2.classList).not.toContain('admin-usage--alert');

    expect(
      screen.getByText(`Última medição: ${localTime('2026-12-29T11:00:00.000Z')}`),
    ).toBeTruthy();
  });

  it('exatamente 80% já é destacado', async () => {
    get.mockResolvedValue(
      overview({
        usage: [
          {
            metric: 'sqsRequests',
            value: 800_000,
            limit: 1_000_000,
            percent: 80,
            takenAt: '2026-12-29T10:00:00.000Z',
          },
        ],
      }),
    );
    await render();

    const row = screen.getByText('Requisições do SQS').closest('li') as HTMLElement;
    expect(row.classList).toContain('admin-usage--alert');
  });

  it('sem medições no mês mostra o texto', async () => {
    get.mockResolvedValue(overview({ usage: [] }));
    await render();

    expect(screen.getByText('Ainda não há medições neste mês.')).toBeTruthy();
    expect(document.querySelector('meter')).toBeNull();
    expect(screen.queryByText(/Última medição/)).toBeNull();
  });

  it('trava desligada: estado, falhas e nenhum botão', async () => {
    get.mockResolvedValue(overview());
    await render();

    expect(screen.getByText('Desligada')).toBeTruthy();
    expect(screen.getByText('Falhas seguidas de medição: 0')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Liberar trava' })).toBeNull();
  });

  it('trava ligada mostra hora e motivo', async () => {
    get.mockResolvedValue(overview({ lock: locked }));
    await render();

    expect(
      screen.getByText(
        `Ligada desde ${localTime('2026-12-29T09:30:00.000Z')}: lambdaRequests em 85,0%`,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Falhas seguidas de medição: 3')).toBeTruthy();
  });

  it('trava ligada sem hora nem motivo registrados mostra só "Ligada"', async () => {
    get.mockResolvedValue(overview({ lock: { ...locked, lockedAt: null, reason: null } }));
    await render();

    expect(screen.getByText('Ligada')).toBeTruthy();
  });

  it('fila agora: contagens e link para a fila', async () => {
    get.mockResolvedValue(overview());
    await render();

    expect(screen.getByText('2 em andamento · 7 hoje')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver fila' }).getAttribute('href')).toBe('/fila');
  });

  it('demo_admin: "Liberar trava" desabilitado com a dica exata e nenhum POST ao clicar', async () => {
    get.mockResolvedValue(overview({ lock: locked }));
    await render('demo_admin');

    const button = screen.getByRole('button', { name: 'Liberar trava' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const hintId = button.getAttribute('aria-describedby') as string;
    expect(document.getElementById(hintId)?.textContent?.trim()).toBe(HINT);

    const confirm = answerConfirm(true);
    button.click();
    await Promise.resolve();

    expect(confirm.open).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('admin: cancelar no diálogo não chama POST', async () => {
    get.mockResolvedValue(overview({ lock: locked }));
    const fixture = await render('admin');
    const button = screen.getByRole('button', { name: 'Liberar trava' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByText(HINT)).toBeNull();

    const confirm = answerConfirm(false);
    button.click();
    await fixture.whenStable();

    expect(confirm.open).toHaveBeenCalled();
    expect(confirm.getAttribute('heading')).toBe('Liberar a trava de custo?');
    expect(confirm.getAttribute('message')).toBe(
      'As conversões voltam a ser aceitas. Confira o consumo antes.',
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('admin: confirmar chama POST /admin/cost-lock/release e recarrega o overview', async () => {
    get.mockResolvedValueOnce(overview({ lock: locked })).mockResolvedValueOnce(overview());
    post.mockResolvedValue(undefined);
    const fixture = await render('admin');

    answerConfirm(true);
    screen.getByRole('button', { name: 'Liberar trava' }).click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();

    expect(post).toHaveBeenCalledWith('/admin/cost-lock/release');
    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Desligada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Liberar trava' })).toBeNull();
  });

  it('admin: clique antes de o <zc-confirm> ser definido espera a definição para abrir', async () => {
    let define!: () => void;
    vi.mocked(customElements.whenDefined).mockReturnValue(
      new Promise((resolve) => (define = () => resolve(HTMLElement))),
    );
    get.mockResolvedValue(overview({ lock: locked }));
    post.mockResolvedValue(undefined);
    const fixture = await render('admin');

    // Ainda sem `open`: antes, o clique lançava "open is not a function" fora do try.
    screen.getByRole('button', { name: 'Liberar trava' }).click();
    await fixture.whenStable();
    expect(customElements.whenDefined).toHaveBeenCalledWith('zc-confirm');
    expect(post).not.toHaveBeenCalled();

    const confirm = answerConfirm(true);
    define();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    expect(confirm.open).toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith('/admin/cost-lock/release');
  });

  it('admin: erro ao liberar vira toast com a mensagem da API', async () => {
    get.mockResolvedValue(overview({ lock: locked }));
    post.mockRejectedValue(new ApiError(403, 'forbidden', 'Sem permissão.'));
    const fixture = await render('admin');

    answerConfirm(true);
    screen.getByRole('button', { name: 'Liberar trava' }).click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    expect(toastError).toHaveBeenCalledWith('Sem permissão.');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('falha ao carregar mostra a mensagem e "Tentar novamente" refaz a busca', async () => {
    get
      .mockRejectedValueOnce(new ApiError(500, 'unknown', 'Erro no servidor.'))
      .mockResolvedValueOnce(overview());
    const fixture = await render();

    expect(screen.getByRole('alert').textContent).toContain('Erro no servidor.');
    screen.getByRole('button', { name: 'Tentar novamente' }).click();
    await fixture.whenStable();

    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Requisições da Lambda')).toBeTruthy();
  });

  it('fila agora ao vivo: com run ativo a cada 1500 ms, sem run ativo a cada 30 s', async () => {
    vi.useFakeTimers();
    get
      .mockResolvedValueOnce(overview())
      .mockResolvedValue(overview({ runs: { active: 0, today: 8 } }));
    const fixture = await render();
    expect(get).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    fixture.detectChanges();
    expect(screen.getByText('0 em andamento · 8 hoje')).toBeTruthy();
    // A atualização não volta para o spinner.
    expect(document.querySelector('.zc-loading')).toBeNull();

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('falha numa atualização mantém os dados e mostra o aviso', async () => {
    vi.useFakeTimers();
    get
      .mockResolvedValueOnce(overview())
      .mockRejectedValueOnce(new ApiError(0, 'unknown', 'Sem conexão.'));
    const fixture = await render();
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    fixture.detectChanges();

    expect(screen.getByRole('alert').textContent).toContain('Sem conexão.');
    expect(screen.getByText('2 em andamento · 7 hoje')).toBeTruthy();
  });

  it('ao sair da tela, para de buscar', async () => {
    vi.useFakeTimers();
    get.mockResolvedValue(overview());
    const fixture = await render();

    fixture.destroy();
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(get).toHaveBeenCalledTimes(1);
  });
  describe('sessão perdida no meio do ciclo', () => {
    it('401: para de buscar e sai para o login com o deep link', async () => {
      vi.useFakeTimers();
      get
        .mockResolvedValueOnce(overview())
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
        .mockResolvedValueOnce(overview())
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
