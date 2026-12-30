import { TestBed } from '@angular/core/testing';
import { screen, within } from '@testing-library/dom';
import type { AdminUsage } from '@zerocast/contracts';
import { ApiClient, ApiError } from '../core/api';
import { UsagePage } from './usage-page';

const usage: AdminUsage = {
  from: '2026-12-01T00:00:00.000Z',
  series: [
    {
      metric: 'lambdaRequests',
      limit: 1_000_000,
      points: [
        { takenAt: '2026-12-01T12:00:00.000Z', value: 10_000 },
        { takenAt: '2026-12-15T12:00:00.000Z', value: 60_000 },
        { takenAt: '2026-12-29T12:00:00.000Z', value: 120_000 },
      ],
    },
    { metric: 'r2ClassA', limit: 1_000_000, points: [] },
  ],
};

const dayMonth = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(iso));

describe('UsagePage', () => {
  let get: ReturnType<typeof vi.fn>;

  async function render() {
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { get } }] });
    const fixture = TestBed.createComponent(UsagePage);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
    return fixture;
  }

  beforeEach(() => {
    get = vi.fn();
  });

  afterEach(() => document.body.replaceChildren());

  it('mostra o carregamento enquanto o histórico não chega', async () => {
    get.mockReturnValue(new Promise(() => undefined));
    await render();

    expect(document.querySelector('.zc-loading[role="status"] .zc-spinner')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/admin/usage');
  });

  it('um gráfico por métrica com aria-label resumindo o último ponto', async () => {
    get.mockResolvedValue(usage);
    await render();

    const [chart, ...others] = screen.getAllByRole('img');
    expect(others).toHaveLength(0);
    expect(chart?.tagName.toLowerCase()).toBe('svg');
    expect(chart?.getAttribute('aria-label')).toBe(
      `Requisições da Lambda: 12% do limite em ${dayMonth('2026-12-29T12:00:00.000Z')}`,
    );
    expect(screen.getByRole('heading', { name: 'Requisições da Lambda' })).toBeTruthy();
  });

  it('o gráfico tem a linha da série e a referência tracejada em 80%', async () => {
    get.mockResolvedValue(usage);
    await render();

    const chart = screen.getByRole('img');
    const line = chart.querySelector('polyline.admin-chart__line') as SVGPolylineElement;
    expect(line.getAttribute('points')?.trim().split(' ')).toHaveLength(3);
    const reference = chart.querySelector('line.admin-chart__threshold') as SVGLineElement;
    expect(reference).toBeTruthy();
    expect(chart.textContent).toContain('80%');
    // Eixo X do dia 1 ao último dia do mês (dezembro: 31).
    expect(chart.textContent).toContain('1');
    expect(chart.textContent).toContain('31');
  });

  it('tabela oculta visualmente com os pontos, para leitor de tela', async () => {
    get.mockResolvedValue(usage);
    await render();

    const table = screen.getByRole('table', { name: 'Requisições da Lambda' });
    expect(table.classList).toContain('zc-table');
    // O visually-hidden fica num contêiner: na própria tabela, o width: 100% do .zc-table
    // vence o width: 1px e a tabela (que ignora overflow) gera rolagem horizontal.
    expect(table.classList).not.toContain('zc-visually-hidden');
    expect(table.parentElement?.classList).toContain('zc-visually-hidden');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows.at(-1)?.textContent).toContain('120.000');
    expect(rows.at(-1)?.textContent).toContain('12%');
  });

  it('série vazia mostra "Sem medições."', async () => {
    get.mockResolvedValue(usage);
    await render();

    const section = screen
      .getByRole('heading', { name: 'Operações classe A do R2' })
      .closest('section') as HTMLElement;
    expect(within(section).getByText('Sem medições.')).toBeTruthy();
    expect(section.querySelector('svg')).toBeNull();
  });

  it('acima de 100% do limite a linha fica dentro do gráfico', async () => {
    get.mockResolvedValue({
      from: '2026-12-01T00:00:00.000Z',
      series: [
        {
          metric: 'sqsRequests',
          limit: 100,
          points: [{ takenAt: '2026-12-10T00:00:00.000Z', value: 250 }],
        },
      ],
    } satisfies AdminUsage);
    await render();

    const chart = screen.getByRole('img');
    expect(chart.getAttribute('aria-label')).toContain('250% do limite');
    const [, y] = (chart.querySelector('polyline')?.getAttribute('points') ?? '').split(',');
    expect(Number(y)).toBeGreaterThanOrEqual(0);
  });

  it('limite zero não divide por zero', async () => {
    get.mockResolvedValue({
      from: '2026-12-01T00:00:00.000Z',
      series: [
        {
          metric: 'r2ClassB',
          limit: 0,
          points: [{ takenAt: '2026-12-10T00:00:00.000Z', value: 5 }],
        },
      ],
    } satisfies AdminUsage);
    await render();

    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('0% do limite');
  });

  it('falha ao carregar mostra a mensagem e "Tentar novamente" refaz a busca', async () => {
    get
      .mockRejectedValueOnce(new ApiError(0, 'unknown', 'Sem servidor.'))
      .mockResolvedValueOnce(usage);
    const fixture = await render();

    expect(screen.getByRole('alert').textContent).toContain('Sem servidor.');
    screen.getByRole('button', { name: 'Tentar novamente' }).click();
    await fixture.whenStable();

    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });
});
