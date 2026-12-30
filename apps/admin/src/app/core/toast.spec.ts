import { toastError } from './toast';

class FakeToaster extends HTMLElement {
  show = vi.fn();
}

describe('toastError', () => {
  it('espera o <zc-toaster> ser definido e chama show() com tom de erro', async () => {
    const pending = toastError('Falhou.');
    // Pedido antes do `define` (o JavaScript dos Web Components carrega depois do bootstrap).
    customElements.define('zc-toaster', FakeToaster);
    const toaster = document.createElement('zc-toaster') as unknown as FakeToaster;
    document.body.append(toaster);

    await pending;

    expect(toaster.show).toHaveBeenCalledWith('Falhou.', { tone: 'error' });
    toaster.remove();
  });

  it('sem <zc-toaster> na página não quebra', async () => {
    await expect(toastError('Falhou.')).resolves.toBeUndefined();
  });
});
