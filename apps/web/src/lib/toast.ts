// Só o tipo: importar o módulo traria o Lit para os bundles do servidor.
import type { ToastOptions } from '@zerocast/design-system/elements';
import { errorMessage } from './error-message';

const TAG = 'zc-toaster';

/** Toasts pedidos antes de o `<zc-toaster>` ser definido, na ordem em que vieram. */
const pending: [message: string, options: ToastOptions | undefined][] = [];

function deliver(message: string, options: ToastOptions | undefined): void {
  document.querySelector(TAG)?.show(message, options);
}

function flush(): void {
  for (const [message, options] of pending.splice(0)) deliver(message, options);
}

/**
 * Mostra um toast no `<zc-toaster>` do layout. Os Web Components carregam depois da hidratação:
 * até lá, o pedido espera na fila e é entregue em `customElements.whenDefined`.
 */
export function showToast(message: string, options?: ToastOptions): void {
  if (typeof window === 'undefined') return;
  // Com a fila ainda por entregar, o novo entra atrás dela para manter a ordem.
  if (pending.length === 0 && customElements.get(TAG)) {
    deliver(message, options);
    return;
  }
  pending.push([message, options]);
  if (pending.length === 1) void customElements.whenDefined(TAG).then(flush);
}

/** Falha de uma ação (ex.: `apiFetch`) como toast de erro, com a mensagem pt-BR do erro. */
export function toastError(error: unknown): void {
  showToast(errorMessage(error), { tone: 'error' });
}
