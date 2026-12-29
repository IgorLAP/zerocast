// Tipos JSX dos Web Components do Design System. Só tipos: nada do Lit entra no bundle.
import type { ZcStatusValue } from '@zerocast/design-system/elements';
import type { DetailedHTMLProps, HTMLAttributes } from 'react';

type ElementProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'zc-toaster': ElementProps;
      'zc-status': ElementProps & {
        status?: ZcStatusValue;
        label?: string;
        /** ISO 8601. */
        'started-at'?: string;
        /** ISO 8601; ausente enquanto o cronômetro corre. */
        'finished-at'?: string;
      };
    }
  }
}
