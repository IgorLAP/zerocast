import { ZcConfirm } from './confirm.js';
import { ZcStatus } from './status.js';
import { ZcToaster } from './toaster.js';

// Idempotente: o módulo pode ser avaliado mais de uma vez (HMR, dois bundles na página).
if (!customElements.get('zc-confirm')) customElements.define('zc-confirm', ZcConfirm);
if (!customElements.get('zc-status')) customElements.define('zc-status', ZcStatus);
if (!customElements.get('zc-toaster')) customElements.define('zc-toaster', ZcToaster);

declare global {
  interface HTMLElementTagNameMap {
    'zc-confirm': ZcConfirm;
    'zc-status': ZcStatus;
    'zc-toaster': ZcToaster;
  }
}

export { ZcConfirm } from './confirm.js';
export { formatElapsed } from './elapsed.js';
export { ZcStatus, type ZcStatusValue } from './status.js';
export { LIVE_REGION_DELAY_MS, ZcToaster, type ToastOptions } from './toaster.js';
