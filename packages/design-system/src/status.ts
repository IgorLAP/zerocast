import { html, LitElement, nothing } from 'lit';
import { formatElapsed } from './elapsed.js';

export type ZcStatusValue = 'queued' | 'processing' | 'done' | 'failed' | 'ready';

const TICK_MS = 100;

/**
 * Status de um run ou de uma qualidade, com cronômetro.
 *
 * `<zc-status status="processing" label="Convertendo" started-at="ISO" finished-at="ISO">`
 *
 * Com `started-at`, mostra o tempo decorrido: corre a cada 100 ms enquanto `finished-at`
 * estiver ausente ou vazio; com `finished-at`, fica fixo na diferença. Light DOM, para
 * herdar as classes `zc-*` da página. O tempo fica em `aria-hidden`: o rótulo é o texto
 * acessível, e o anúncio da mudança de estado é da região viva da página.
 */
export class ZcStatus extends LitElement {
  static override properties = {
    status: { reflect: true },
    label: {},
    startedAt: { attribute: 'started-at' },
    finishedAt: { attribute: 'finished-at' },
  };

  // `declare` não emite campo de classe, que esconderia os acessores reativos do Lit.
  declare status: ZcStatusValue | undefined;
  declare label: string;
  declare startedAt: string | undefined;
  declare finishedAt: string | undefined;

  #interval: ReturnType<typeof setInterval> | undefined;

  constructor() {
    super();
    this.label = '';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#syncTimer();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stopTimer();
  }

  protected override updated(): void {
    this.#syncTimer();
  }

  get #running(): boolean {
    return Boolean(this.startedAt) && !this.finishedAt;
  }

  #syncTimer(): void {
    if (this.isConnected && this.#running) {
      this.#interval ??= setInterval(() => this.requestUpdate(), TICK_MS);
    } else {
      this.#stopTimer();
    }
  }

  #stopTimer(): void {
    clearInterval(this.#interval);
    this.#interval = undefined;
  }

  protected override render() {
    const elapsed = this.startedAt
      ? formatElapsed(this.startedAt, this.finishedAt ? Date.parse(this.finishedAt) : Date.now())
      : undefined;
    return html`<span class="zc-status__label">${this.label}</span>${elapsed === undefined
        ? nothing
        : html` <span class="zc-status__time" aria-hidden="true">${elapsed}</span>`}`;
  }
}
