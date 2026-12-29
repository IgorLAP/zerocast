import { html, LitElement, nothing } from 'lit';

let nextId = 0;

/**
 * Pergunta de confirmação em `<dialog>` modal nativo.
 *
 * `<zc-confirm heading="Apagar o clipe?" message="Não dá para desfazer." confirm-label="Apagar">`
 * e `await el.open()`: resolve `true` no confirmar e `false` no cancelar ou no Esc.
 *
 * O foco inicial vai para o cancelar (ação destrutiva nunca é o padrão) e, ao fechar, volta
 * para o elemento que tinha foco antes de `open()`. Chamar `open()` com o diálogo aberto
 * devolve a mesma promise. Light DOM, para herdar as classes `zc-*` da página.
 */
export class ZcConfirm extends LitElement {
  static override properties = {
    heading: {},
    message: {},
    confirmLabel: { attribute: 'confirm-label' },
    cancelLabel: { attribute: 'cancel-label' },
  };

  // `declare` não emite campo de classe, que esconderia os acessores reativos do Lit.
  declare heading: string;
  declare message: string;
  declare confirmLabel: string;
  declare cancelLabel: string;

  readonly #headingId = `zc-confirm-${++nextId}-heading`;
  #pending: Promise<boolean> | undefined;
  #resolve: ((confirmed: boolean) => void) | undefined;
  #returnFocus: HTMLElement | undefined;

  constructor() {
    super();
    this.heading = '';
    this.message = '';
    this.confirmLabel = 'Confirmar';
    this.cancelLabel = 'Cancelar';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  open(): Promise<boolean> {
    if (this.#pending) return this.#pending;
    const active = document.activeElement;
    this.#returnFocus = active instanceof HTMLElement ? active : undefined;
    this.#pending = new Promise<boolean>((resolve) => {
      this.#resolve = resolve;
    });
    this.#dialog.showModal();
    this.querySelector<HTMLButtonElement>('.zc-button--secondary')?.focus();
    return this.#pending;
  }

  get #dialog(): HTMLDialogElement {
    return this.querySelector('dialog') as HTMLDialogElement;
  }

  #finish(confirmed: boolean): void {
    if (!this.#resolve) return;
    const resolve = this.#resolve;
    this.#resolve = undefined;
    this.#pending = undefined;
    this.#dialog.close();
    this.#returnFocus?.focus();
    this.#returnFocus = undefined;
    resolve(confirmed);
  }

  #onCancel = (event: Event): void => {
    // O fechamento é nosso, para resolver a promise e devolver o foco no mesmo passo.
    event.preventDefault();
    this.#finish(false);
  };

  protected override render() {
    return html`<dialog
      class="zc-confirm"
      aria-labelledby=${this.#headingId}
      @cancel=${this.#onCancel}
    >
      <h2 class="zc-confirm__heading" id=${this.#headingId}>${this.heading}</h2>
      ${this.message ? html`<p class="zc-confirm__message">${this.message}</p>` : nothing}
      <div class="zc-actions zc-confirm__actions">
        <button
          type="button"
          class="zc-button zc-button--secondary"
          @click=${() => this.#finish(false)}
        >
          ${this.cancelLabel}
        </button>
        <button type="button" class="zc-button" @click=${() => this.#finish(true)}>
          ${this.confirmLabel}
        </button>
      </div>
    </dialog>`;
  }
}
