import { Component, inject, type OnInit, signal } from '@angular/core';
import type { Film } from '@zerocast/contracts';
import { ApiClient, ApiError, errorMessage } from '../core/api';
import { toastError } from '../core/toast';
import { WriteButton } from '../shared/write-button';

/** Os 4 campos editoriais, como digitados (os números chegam como texto do `<input>`). */
interface EditorialForm {
  title: string;
  synopsis: string;
  year: string;
  durationSeconds: string;
}

type FieldErrors = Partial<Record<keyof EditorialForm, string>>;

const MIN_YEAR = 1900;
const DIGITS = /^\d+$/;

/** Ano inteiro entre 1900 e o ano atual + 1; duração inteira > 0. `null` quando tudo vale. */
function validate(form: EditorialForm): FieldErrors | null {
  const errors: FieldErrors = {};
  if (!form.title.trim()) errors.title = 'Informe o título.';
  if (!form.synopsis.trim()) errors.synopsis = 'Informe a sinopse.';

  const maxYear = new Date().getFullYear() + 1;
  const year = Number(form.year);
  if (!DIGITS.test(form.year.trim()) || year < MIN_YEAR || year > maxYear) {
    errors.year = `Informe um ano inteiro entre ${MIN_YEAR} e ${maxYear}.`;
  }
  if (!DIGITS.test(form.durationSeconds.trim()) || Number(form.durationSeconds) <= 0) {
    errors.durationSeconds = 'Informe a duração em segundos: um número inteiro maior que zero.';
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

function toForm(film: Film): EditorialForm {
  return {
    title: film.title,
    synopsis: film.synopsis,
    year: String(film.year),
    durationSeconds: String(film.durationSeconds),
  };
}

/** Catálogo: lista dos filmes publicados e edição dos campos editoriais (`PATCH /films/:slug`). */
@Component({
  selector: 'app-catalog-page',
  imports: [WriteButton],
  templateUrl: './catalog-page.html',
  styleUrl: './catalog-page.css',
})
export class CatalogPage implements OnInit {
  private readonly api = inject(ApiClient);
  private saving = false;

  protected readonly films = signal<Film[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly selected = signal<Film | null>(null);
  protected readonly form = signal<EditorialForm>({
    title: '',
    synopsis: '',
    year: '',
    durationSeconds: '',
  });
  protected readonly errors = signal<FieldErrors>({});
  protected readonly apiError = signal<string | null>(null);
  protected readonly saved = signal(false);

  ngOnInit(): void {
    void this.load();
  }

  /** Também é o "Tentar novamente". */
  protected async load(): Promise<void> {
    if (this.films() === null) this.loading.set(true);
    try {
      // `GET /films` é público com cache de 60 s: o admin precisa ver na hora o que salvou.
      this.films.set(await this.api.get<Film[]>('/films', { cache: 'no-cache' }));
      this.loadError.set(null);
    } catch (error) {
      this.loadError.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected select(film: Film): void {
    this.selected.set(film);
    this.form.set(toForm(film));
    this.errors.set({});
    this.apiError.set(null);
    this.saved.set(false);
  }

  protected update(field: keyof EditorialForm, event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.form.update((form) => ({ ...form, [field]: value }));
  }

  /** Disparado só pelo botão de escrita: quem não pode escrever não chega aqui. */
  protected async save(): Promise<void> {
    const film = this.selected();
    if (!film || this.saving) return;

    const form = this.form();
    const errors = validate(form);
    this.errors.set(errors ?? {});
    this.apiError.set(null);
    this.saved.set(false);
    if (errors) return;

    const body: Pick<Film, 'title' | 'synopsis' | 'year' | 'durationSeconds'> = {
      title: form.title.trim(),
      synopsis: form.synopsis.trim(),
      year: Number(form.year),
      durationSeconds: Number(form.durationSeconds),
    };

    this.saving = true;
    try {
      const updated = await this.api.patch<Film>(`/films/${encodeURIComponent(film.slug)}`, body);
      this.selected.set(updated);
      this.form.set(toForm(updated));
      this.saved.set(true);
      await this.load();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed') {
        this.apiError.set(error.message);
      } else {
        void toastError(errorMessage(error));
      }
    } finally {
      this.saving = false;
    }
  }
}
