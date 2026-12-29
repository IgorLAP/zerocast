import { html, LitElement } from 'lit';
import { repeat } from 'lit/directives/repeat.js';

export interface ToastOptions {
  /** `error` (padrão) é anunciado na hora; `info`, quando o leitor de tela estiver livre. */
  tone?: 'error' | 'info';
  /**
   * Quanto tempo o toast fica visível; padrão 10000 ms para `error` e 6000 ms para `info`. O tempo
   * para enquanto o ponteiro ou o foco estiver sobre o toast.
   */
  durationMs?: number;
}

interface Toast {
  id: number;
  message: string;
  tone: 'error' | 'info';
  /** Temporizador em curso; `undefined` enquanto pausado. */
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Tempo que falta para sumir, atualizado a cada pausa. */
  remainingMs: number;
  /** `Date.now()` de quando o temporizador atual começou. */
  startedAt: number;
  hovered: boolean;
  focused: boolean;
}

const DEFAULT_DURATION_MS: Record<Toast['tone'], number> = { error: 10000, info: 6000 };
const MAX_VISIBLE = 3;
/**
 * Espera entre as regiões vivas entrarem no DOM e a primeira mensagem: o leitor de tela precisa
 * registrar a região vazia antes, senão ignora o conteúdo que nasceu com ela.
 */
export const LIVE_REGION_DELAY_MS = 100;

/**
 * Avisos passageiros (toasts) da página: `document.querySelector('zc-toaster').show('Falhou.')`.
 *
 * As duas regiões vivas (`role="status"` para `info`, `role="alert"` para `error`) são
 * renderizadas vazias desde o primeiro render: leitores de tela ignoram regiões criadas junto
 * com o conteúdo. `aria-atomic="false"` faz o leitor anunciar só o toast novo, não a região
 * inteira (os papéis `status` e `alert` são atômicos por padrão). Cada toast some depois de
 * `durationMs` (o tempo para enquanto o ponteiro ou o foco estiver sobre ele), tem um botão
 * "Fechar" e, com mais de três na tela, o mais antigo sai. Light DOM,
 * para herdar as classes `zc-*` da página.
 *
 * Um `show()` antes de as regiões estarem no DOM (ex.: logo depois do `define`, antes do primeiro
 * render) fica guardado e é entregue `LIVE_REGION_DELAY_MS` depois do primeiro render.
 */
export class ZcToaster extends LitElement {
  #toasts: Toast[] = [];
  #nextId = 0;
  /** As regiões vivas já estão no DOM há tempo suficiente para anunciar. */
  #live = false;
  #early: [message: string, options: ToastOptions][] = [];
  #liveTimer: ReturnType<typeof setTimeout> | undefined;

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Tirado da página antes de ficar pronto: o primeiro render já passou, agenda de novo.
    if (this.hasUpdated) this.#scheduleLive();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#liveTimer);
    this.#liveTimer = undefined;
    for (const toast of this.#toasts) clearTimeout(toast.timer);
    this.#toasts = [];
  }

  protected override firstUpdated(): void {
    this.#scheduleLive();
  }

  #scheduleLive(): void {
    if (this.#live) return;
    this.#liveTimer ??= setTimeout(() => {
      this.#liveTimer = undefined;
      this.#live = true;
      for (const [message, options] of this.#early.splice(0)) this.show(message, options);
    }, LIVE_REGION_DELAY_MS);
  }

  show(message: string, options: ToastOptions = {}): void {
    if (!this.#live) {
      this.#early.push([message, options]);
      return;
    }
    const id = this.#nextId++;
    const tone = options.tone ?? 'error';
    const toast: Toast = {
      id,
      message,
      tone,
      timer: undefined,
      remainingMs: options.durationMs ?? DEFAULT_DURATION_MS[tone],
      startedAt: 0,
      hovered: false,
      focused: false,
    };
    this.#start(toast);
    this.#toasts = [...this.#toasts, toast];
    while (this.#toasts.length > MAX_VISIBLE) {
      const [oldest] = this.#toasts;
      if (oldest) this.#dismiss(oldest.id);
    }
    this.requestUpdate();
  }

  #start(toast: Toast): void {
    toast.startedAt = Date.now();
    toast.timer = setTimeout(() => this.#dismiss(toast.id), toast.remainingMs);
  }

  /** Pausa ou retoma conforme o ponteiro e o foco; retoma com o tempo que faltava. */
  #sync(toast: Toast): void {
    const paused = toast.hovered || toast.focused;
    if (paused && toast.timer !== undefined) {
      clearTimeout(toast.timer);
      toast.timer = undefined;
      toast.remainingMs = Math.max(0, toast.remainingMs - (Date.now() - toast.startedAt));
    } else if (!paused && toast.timer === undefined && this.#toasts.includes(toast)) {
      this.#start(toast);
    }
  }

  #hover(toast: Toast, hovered: boolean): void {
    toast.hovered = hovered;
    this.#sync(toast);
  }

  #focusOut(toast: Toast, event: FocusEvent): void {
    const current = event.currentTarget as HTMLElement;
    // Foco andando entre elementos do mesmo toast não retoma.
    if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
    toast.focused = false;
    this.#sync(toast);
  }

  #focusIn(toast: Toast): void {
    toast.focused = true;
    this.#sync(toast);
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
        html`<div
          class="zc-toast zc-toast--${t.tone}"
          @mouseenter=${() => this.#hover(t, true)}
          @mouseleave=${() => this.#hover(t, false)}
          @focusin=${() => this.#focusIn(t)}
          @focusout=${(event: FocusEvent) => this.#focusOut(t, event)}
        >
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
