// Só o tipo: o módulo dos Web Components é carregado por `import()` no main.ts.
import type { ZcToaster } from '@zerocast/design-system/elements';

const TAG = 'zc-toaster';

/**
 * Toast de erro no `<zc-toaster>` da raiz. Os Web Components carregam depois do bootstrap:
 * o pedido espera `customElements.whenDefined` (mesmo papel de `apps/web/src/lib/toast.ts`).
 */
export async function toastError(message: string): Promise<void> {
  await customElements.whenDefined(TAG);
  document.querySelector<ZcToaster>(TAG)?.show(message, { tone: 'error' });
}
