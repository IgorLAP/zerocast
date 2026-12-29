'use client';

import { useEffect } from 'react';

/**
 * Carrega os Web Components do Design System (`<zc-toaster>`, `<zc-status>`) só no cliente,
 * depois da hidratação: o Lit fica fora do bundle do servidor, e o React hidrata os elementos
 * ainda vazios, como vieram do SSR. Até a definição, o CSS reserva o espaço com `:not(:defined)`.
 */
export function DesignSystemElements() {
  useEffect(() => {
    import('@zerocast/design-system/elements').catch((error: unknown) => {
      // Sem os elementos, os toasts e o cronômetro não aparecem; o resto da página segue.
      console.error('Falha ao carregar os Web Components do Design System.', error);
    });
  }, []);
  return null;
}
