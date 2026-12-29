import { ZcStatus } from './status.js';

// Idempotente: o módulo pode ser avaliado mais de uma vez (HMR, dois bundles na página).
if (!customElements.get('zc-status')) customElements.define('zc-status', ZcStatus);

declare global {
  interface HTMLElementTagNameMap {
    'zc-status': ZcStatus;
  }
}

export { formatElapsed } from './elapsed.js';
export { ZcStatus, type ZcStatusValue } from './status.js';
