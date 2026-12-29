import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { screen } from '@testing-library/dom';
import type { Film, Me } from '@zerocast/contracts';
import { ApiClient, ApiError, NETWORK_ERROR_MESSAGE } from '../core/api';
import { SessionService } from '../core/session';
import { toastError } from '../core/toast';
import { CatalogPage } from './catalog-page';

vi.mock('../core/toast', () => ({ toastError: vi.fn() }));

const HINT = 'Ação disponível apenas para o administrador. Este é um modo demonstração.';
const MAX_YEAR = new Date().getFullYear() + 1;

function film(patch: Partial<Film> = {}): Film {
  return {
    slug: 'sintel',
    title: 'Sintel',
    synopsis: 'Uma jovem procura o dragão que criou.',
    year: 2010,
    durationSeconds: 888,
    posterPath: 'm/sintel/poster.jpg',
    masterPath: 'm/sintel/master.m3u8',
    subtitles: [{ lang: 'pt-BR', label: 'Português', path: 'm/sintel/pt.vtt', default: true }],
    license: {
      name: 'CC BY 3.0',
      url: 'https://creativecommons.org/licenses/by/3.0/',
      credit: 'Blender Foundation',
    },
    ...patch,
  };
}

const bunny = film({ slug: 'big-buck-bunny', title: 'Big Buck Bunny', year: 2008 });

describe('CatalogPage', () => {
  let get: ReturnType<typeof vi.fn>;
  let patch: ReturnType<typeof vi.fn>;

  async function render(role: Me['role'] = 'admin') {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { get, patch } },
        { provide: SessionService, useValue: { canWrite: signal(role === 'admin') } },
      ],
    });
    const fixture = TestBed.createComponent(CatalogPage);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
    return fixture;
  }

  /** Espera as promessas do componente (PATCH, recarga) e redesenha. */
  async function settle(fixture: ComponentFixture<CatalogPage>) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function open(fixture: ComponentFixture<CatalogPage>, name: RegExp | string) {
    screen.getByRole('button', { name }).click();
    await fixture.whenStable();
  }

  function field(label: string) {
    return screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;
  }

  function type(label: string, value: string) {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function save(fixture: ComponentFixture<CatalogPage>) {
    screen.getByRole('button', { name: 'Salvar' }).click();
    await settle(fixture);
  }

  /** Mensagem de erro inline ligada ao campo por `aria-describedby`. */
  function fieldError(label: string): string | null {
    const id = field(label).getAttribute('aria-describedby');
    if (!id) return null;
    const error = document.getElementById(id);
    expect(error?.getAttribute('role')).toBe('alert');
    expect(error?.classList).toContain('zc-form-error');
    return error?.textContent?.trim() ?? null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    get = vi.fn();
    patch = vi.fn();
  });

  afterEach(() => document.body.replaceChildren());

  it('mostra o carregamento enquanto a lista não chega', async () => {
    get.mockReturnValue(new Promise(() => undefined));
    await render();

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Catálogo');
    expect(document.querySelector('.zc-loading[role="status"] .zc-spinner')).toBeTruthy();
    // `no-cache`: o `GET /films` é público com cache de 60 s e o admin precisa ver o que salvou.
    expect(get).toHaveBeenCalledWith('/films', { cache: 'no-cache' });
  });

  it('lista os filmes com título e ano, sem formulário até escolher um', async () => {
    get.mockResolvedValue([film(), bunny]);
    await render();

    expect(screen.getByRole('button', { name: 'Sintel (2010)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Big Buck Bunny (2008)' })).toBeTruthy();
    expect(document.querySelector('form')).toBeNull();
  });

  it('lista vazia mostra o texto', async () => {
    get.mockResolvedValue([]);
    await render();

    expect(screen.getByText('Nenhum filme publicado.')).toBeTruthy();
  });

  it('falha ao carregar mostra a mensagem e "Tentar novamente" refaz a busca', async () => {
    get
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Erro interno. Tente novamente.'))
      .mockResolvedValueOnce([film()]);
    const fixture = await render();

    expect(screen.getByRole('alert').textContent).toContain('Erro interno. Tente novamente.');
    screen.getByRole('button', { name: 'Tentar novamente' }).click();
    await settle(fixture);

    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sintel (2010)' })).toBeTruthy();
  });

  it('o formulário tem só título, sinopse, ano e duração, com <label> nativo e zc-field', async () => {
    get.mockResolvedValue([film(), bunny]);
    const fixture = await render();
    await open(fixture, 'Sintel (2010)');

    const form = document.querySelector('form') as HTMLFormElement;
    const controls = [...form.querySelectorAll('input, textarea, select')];
    expect(controls).toHaveLength(4);
    expect(form.querySelectorAll('label')).toHaveLength(4);
    for (const control of controls) {
      expect(control.closest('.zc-field')).toBeTruthy();
    }

    expect(field('Título').value).toBe('Sintel');
    expect(field('Sinopse').tagName).toBe('TEXTAREA');
    expect(field('Sinopse').value).toBe('Uma jovem procura o dragão que criou.');
    expect(field('Ano').value).toBe('2010');
    expect(field('Duração (segundos)').value).toBe('888');

    await open(fixture, 'Big Buck Bunny (2008)');
    expect(field('Título').value).toBe('Big Buck Bunny');
    expect(field('Ano').value).toBe('2008');
  });

  describe('validação no cliente (nenhum PATCH sai)', () => {
    async function openSintel() {
      get.mockResolvedValue([film()]);
      const fixture = await render();
      await open(fixture, 'Sintel (2010)');
      return fixture;
    }

    it('título e sinopse obrigatórios (só espaços não vale)', async () => {
      const fixture = await openSintel();
      type('Título', '   ');
      type('Sinopse', '');
      await save(fixture);

      expect(fieldError('Título')).toBe('Informe o título.');
      expect(fieldError('Sinopse')).toBe('Informe a sinopse.');
      expect(field('Título').getAttribute('aria-invalid')).toBe('true');
      expect(fieldError('Ano')).toBeNull();
      expect(fieldError('Duração (segundos)')).toBeNull();
      expect(patch).not.toHaveBeenCalled();
    });

    it.each(['', '1899', String(MAX_YEAR + 1), '2000.5', 'abc'])(
      'ano "%s" é recusado',
      async (year) => {
        const fixture = await openSintel();
        type('Ano', year);
        await save(fixture);

        expect(fieldError('Ano')).toBe(`Informe um ano inteiro entre 1900 e ${MAX_YEAR}.`);
        expect(patch).not.toHaveBeenCalled();
      },
    );

    it.each(['', '0', '-5', '12.5'])('duração "%s" é recusada', async (duration) => {
      const fixture = await openSintel();
      type('Duração (segundos)', duration);
      await save(fixture);

      expect(fieldError('Duração (segundos)')).toBe(
        'Informe a duração em segundos: um número inteiro maior que zero.',
      );
      expect(patch).not.toHaveBeenCalled();
    });

    it('os limites valem: 1900, ano atual + 1 e duração 1', async () => {
      patch.mockResolvedValue(film());
      const fixture = await openSintel();
      type('Ano', '1900');
      type('Duração (segundos)', '1');
      await save(fixture);
      expect(patch).toHaveBeenCalledTimes(1);

      type('Ano', String(MAX_YEAR));
      await save(fixture);
      expect(patch).toHaveBeenCalledTimes(2);
      expect(fieldError('Ano')).toBeNull();
    });

    it('corrigir e salvar de novo limpa os erros', async () => {
      patch.mockResolvedValue(film());
      const fixture = await openSintel();
      type('Título', '');
      await save(fixture);
      expect(fieldError('Título')).toBe('Informe o título.');

      type('Título', 'Sintel');
      await save(fixture);
      expect(fieldError('Título')).toBeNull();
      expect(patch).toHaveBeenCalledTimes(1);
    });
  });

  it('demo_admin: "Salvar" desabilitado com a dica e nenhum PATCH sai', async () => {
    get.mockResolvedValue([film()]);
    const fixture = await render('demo_admin');
    await open(fixture, 'Sintel (2010)');

    const button = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const hintId = button.getAttribute('aria-describedby') as string;
    expect(document.getElementById(hintId)?.textContent?.trim()).toBe(HINT);

    // Nem com o `disabled` removido, nem pelo envio do formulário.
    button.disabled = false;
    button.click();
    (document.querySelector('form') as HTMLFormElement).requestSubmit();
    await settle(fixture);
    expect(patch).not.toHaveBeenCalled();
  });

  it('admin: o PATCH leva exatamente os 4 campos; sucesso mostra "Filme salvo." e recarrega a lista', async () => {
    const saved = film({
      title: 'Sintel (versão do diretor)',
      synopsis: 'Nova sinopse.',
      year: 2011,
      durationSeconds: 900,
    });
    get.mockResolvedValueOnce([film(), bunny]).mockResolvedValueOnce([saved, bunny]);
    patch.mockResolvedValue(saved);
    const fixture = await render('admin');
    await open(fixture, 'Sintel (2010)');

    type('Título', '  Sintel (versão do diretor) ');
    type('Sinopse', 'Nova sinopse.');
    type('Ano', '2011');
    type('Duração (segundos)', '900');
    await save(fixture);

    expect(patch).toHaveBeenCalledTimes(1);
    const [path, body] = patch.mock.calls[0] as [string, unknown];
    expect(path).toBe('/films/sintel');
    expect(body).toStrictEqual({
      title: 'Sintel (versão do diretor)',
      synopsis: 'Nova sinopse.',
      year: 2011,
      durationSeconds: 900,
    });

    const notice = screen.getByText('Filme salvo.');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.classList).toContain('zc-notice');
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith('/films', { cache: 'no-cache' });
    expect(screen.getByRole('button', { name: 'Sintel (versão do diretor) (2011)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sintel (2010)' })).toBeNull();

    // Escolher outro filme tira o aviso.
    await open(fixture, 'Big Buck Bunny (2008)');
    expect(screen.queryByText('Filme salvo.')).toBeNull();
  });

  it('slug com caractere especial vai codificado no caminho', async () => {
    get.mockResolvedValue([film({ slug: 'a b' })]);
    patch.mockResolvedValue(film({ slug: 'a b' }));
    const fixture = await render('admin');
    await open(fixture, 'Sintel (2010)');
    await save(fixture);

    expect(patch).toHaveBeenCalledWith('/films/a%20b', expect.any(Object));
  });

  it('erro de validação da API aparece inline, sem toast', async () => {
    get.mockResolvedValue([film()]);
    patch.mockRejectedValue(
      new ApiError(
        400,
        'validation_failed',
        'Dados inválidos. Revise os campos e tente novamente.',
      ),
    );
    const fixture = await render('admin');
    await open(fixture, 'Sintel (2010)');
    await save(fixture);

    const alert = screen.getByRole('alert');
    expect(alert.textContent?.trim()).toBe('Dados inválidos. Revise os campos e tente novamente.');
    expect(alert.classList).toContain('zc-form-error');
    expect(alert.closest('form')).toBeTruthy();
    expect(toastError).not.toHaveBeenCalled();
    expect(screen.queryByText('Filme salvo.')).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      new ApiError(403, 'forbidden', 'Você não tem permissão para isso.'),
      'Você não tem permissão para isso.',
    ],
    [new Error('quebrou'), NETWORK_ERROR_MESSAGE],
  ])('outro erro vira toast (%s)', async (error, message) => {
    get.mockResolvedValue([film()]);
    patch.mockRejectedValue(error);
    const fixture = await render('admin');
    await open(fixture, 'Sintel (2010)');
    await save(fixture);

    expect(toastError).toHaveBeenCalledWith(message);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Filme salvo.')).toBeNull();
  });

  it('um segundo clique enquanto salva não manda outro PATCH', async () => {
    get.mockResolvedValue([film()]);
    let finish: (value: Film) => void = () => undefined;
    patch.mockReturnValue(new Promise<Film>((resolve) => (finish = resolve)));
    const fixture = await render('admin');
    await open(fixture, 'Sintel (2010)');

    const button = screen.getByRole('button', { name: 'Salvar' });
    button.click();
    button.click();
    expect(patch).toHaveBeenCalledTimes(1);

    finish(film());
    await settle(fixture);
    expect(screen.getByText('Filme salvo.')).toBeTruthy();
  });
});
