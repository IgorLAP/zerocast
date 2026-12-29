import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from './api/client';
import { NETWORK_ERROR_MESSAGE } from './error-message';
import { showToast, toastError } from './toast';

const shown = vi.fn();

/** Stand-in do `<zc-toaster>` do Design System: o jsdom não roda o Lit. */
class FakeToaster extends HTMLElement {
  show(message: string, options?: unknown): void {
    shown(message, options);
  }
}

// Os casos dependem da ordem: o `define` vale até o fim do arquivo.
describe('toast', () => {
  beforeAll(() => {
    document.body.append(document.createElement('zc-toaster'));
  });
  afterAll(() => document.body.replaceChildren());

  it('antes do define, enfileira e entrega depois, na ordem', async () => {
    showToast('primeiro');
    showToast('segundo', { tone: 'info' });
    expect(shown).not.toHaveBeenCalled();

    customElements.define('zc-toaster', FakeToaster);
    await customElements.whenDefined('zc-toaster');
    await Promise.resolve();

    expect(shown.mock.calls).toEqual([
      ['primeiro', undefined],
      ['segundo', { tone: 'info' }],
    ]);
  });

  it('depois do define, entrega na hora', () => {
    shown.mockClear();
    showToast('agora', { durationMs: 1000 });
    expect(shown).toHaveBeenCalledWith('agora', { durationMs: 1000 });
  });

  it('toastError mostra a mensagem da API como erro', () => {
    shown.mockClear();
    toastError(new ApiClientError(502, 'internal', 'm'));
    expect(shown).toHaveBeenCalledWith('m', { tone: 'error' });
  });

  it('toastError sem mensagem usa a de falha de rede', () => {
    shown.mockClear();
    toastError(new TypeError(''));
    expect(shown).toHaveBeenCalledWith(NETWORK_ERROR_MESSAGE, { tone: 'error' });
  });
});
