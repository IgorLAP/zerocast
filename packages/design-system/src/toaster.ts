import { html, LitElement } from 'lit';
import { repeat } from 'lit/directives/repeat.js';

export interface ToastOptions {
  /** `error` (padrão) é anunciado na hora; `info`, quando o leitor de tela estiver livre. */
  tone?: 'error' | 'info';
  /** Quanto tempo o toast fica visível; padrão 6000 ms. */
  durationMs?: number;
}

interface Toast {
  id: number;
  message: string;
  tone: 'error' | 'info';
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_DURATION_MS = 6000;
const MAX_VISIBLE = 3;

/**
 * Avisos passageiros (toasts) da página: `document.querySelector('zc-toaster').show('Falhou.')`.
 *
 * As duas regiões vivas (`role="status"` para `info`, `role="alert"` para `error`) são
 * renderizadas vazias desde o primeiro render: leitores de tela ignoram regiões criadas junto
 * com o conteúdo. `aria-atomic="false"` faz o leitor anunciar só o toast novo, não a região
 * inteira (os papéis `status` e `alert` são atômicos por padrão). Cada toast some depois de
 * `durationMs`, tem um botão "Fechar" e, com mais de três na tela, o mais antigo sai. Light DOM,
 * para herdar as classes `zc-*` da página.
 */
export class ZcToaster extends LitElement {
  #toasts: Toast[] = [];
  #nextId = 0;

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const toast of this.#toasts) clearTimeout(toast.timer);
    this.#toasts = [];
  }

  show(message: string, options: ToastOptions = {}): void {
    const id = this.#nextId++;
    const timer = setTimeout(() => this.#dismiss(id), options.durationMs ?? DEFAULT_DURATION_MS);
    this.#toasts = [...this.#toasts, { id, message, tone: options.tone ?? 'error', timer }];
    while (this.#toasts.length > MAX_VISIBLE) {
      const [oldest] = this.#toasts;
      if (oldest) this.#dismiss(oldest.id);
    }
    this.requestUpdate();
  }

  #dismiss(id: number): void {
    const toast = this.#toasts.find((t) => t.id === id);
    if (!toast) return;
    clearTimeout(toast.timer);
    this.#toasts = this.#toasts.filter((t) => t.id !== id);
    this.requestUpdate();
  }

  #region(tone: Toast['tone']) {
    return repeat(
      this.#toasts.filter((t) => t.tone === tone),
      (t) => t.id,
      (t) =>
        html`<div class="zc-toast zc-toast--${t.tone}">
          <p class="zc-toast__message">${t.message}</p>
          <button type="button" class="zc-link-button" @click=${() => this.#dismiss(t.id)}>
            Fechar
          </button>
        </div>`,
    );
  }

  protected override render() {
    return html`<div
        class="zc-toaster__region"
        role="status"
        aria-live="polite"
        aria-atomic="false"
      >
        ${this.#region('info')}
      </div>
      <div class="zc-toaster__region" role="alert" aria-live="assertive" aria-atomic="false">
        ${this.#region('error')}
      </div>`;
  }
}
