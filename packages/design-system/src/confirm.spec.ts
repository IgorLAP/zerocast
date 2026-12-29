import { afterEach, describe, expect, it } from 'vitest';
import { ZcConfirm } from './index.js';

async function mount(attrs: Record<string, string> = {}): Promise<ZcConfirm> {
  const el = document.createElement('zc-confirm') as ZcConfirm;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

/** `open()` espera o render pendente antes do `showModal()`. */
async function openAndWait(el: ZcConfirm): Promise<{ result: Promise<boolean> }> {
  const result = el.open();
  await el.updateComplete;
  // Embrulhada: uma função async que devolvesse a promise esperaria pela resposta.
  return { result };
}

function dialog(el: ZcConfirm): HTMLDialogElement {
  const found = el.querySelector('dialog');
  if (!found) throw new Error('sem <dialog>');
  return found;
}

function button(el: ZcConfirm, text: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  if (!found) throw new Error(`sem botão "${text}"`);
  return found;
}

describe('<zc-confirm>', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('está registrado como custom element', () => {
    expect(customElements.get('zc-confirm')).toBe(ZcConfirm);
  });

  it('renderiza em Light DOM com o <dialog> fechado', async () => {
    const el = await mount({ heading: 'Apagar?' });
    expect(el.shadowRoot).toBeNull();
    expect(dialog(el).open).toBe(false);
  });

  it('open() abre o diálogo com o foco no botão de cancelar', async () => {
    const el = await mount({ heading: 'Apagar?', 'cancel-label': 'Voltar' });
    await openAndWait(el);
    expect(dialog(el).open).toBe(true);
    expect(document.activeElement).toBe(button(el, 'Voltar'));
  });

  it('usa os rótulos padrão Confirmar e Cancelar', async () => {
    const el = await mount({ heading: 'Apagar?' });
    expect(button(el, 'Confirmar').className).toBe('zc-button');
    expect(button(el, 'Cancelar').className).toBe('zc-button zc-button--secondary');
  });

  it('confirmar resolve true e fecha', async () => {
    const el = await mount({ heading: 'Apagar?', 'confirm-label': 'Apagar' });
    const { result } = await openAndWait(el);
    button(el, 'Apagar').click();
    await expect(result).resolves.toBe(true);
    expect(dialog(el).open).toBe(false);
  });

  it('cancelar resolve false e fecha', async () => {
    const el = await mount({ heading: 'Apagar?' });
    const { result } = await openAndWait(el);
    button(el, 'Cancelar').click();
    await expect(result).resolves.toBe(false);
    expect(dialog(el).open).toBe(false);
  });

  it('Esc (evento cancel do <dialog>) resolve false', async () => {
    const el = await mount({ heading: 'Apagar?' });
    const { result } = await openAndWait(el);
    dialog(el).dispatchEvent(new Event('cancel', { cancelable: true }));
    await expect(result).resolves.toBe(false);
    expect(dialog(el).open).toBe(false);
  });

  it('open() com o diálogo aberto devolve a mesma promise', async () => {
    const el = await mount({ heading: 'Apagar?' });
    const { result: first } = await openAndWait(el);
    expect(el.open()).toBe(first);
    button(el, 'Cancelar').click();
    await expect(first).resolves.toBe(false);
  });

  it('pode ser aberto de novo depois de fechar', async () => {
    const el = await mount({ heading: 'Apagar?' });
    const { result: first } = await openAndWait(el);
    button(el, 'Cancelar').click();
    await first;
    const { result: second } = await openAndWait(el);
    expect(second).not.toBe(first);
    button(el, 'Confirmar').click();
    await expect(second).resolves.toBe(true);
  });

  it('ao fechar, devolve o foco ao elemento focado antes de open()', async () => {
    const outside = document.createElement('button');
    outside.textContent = 'Apagar clipe';
    document.body.append(outside);
    const el = await mount({ heading: 'Apagar?' });
    outside.focus();
    const { result } = await openAndWait(el);
    expect(document.activeElement).not.toBe(outside);
    button(el, 'Confirmar').click();
    await result;
    expect(document.activeElement).toBe(outside);
  });

  it('close() externo no <dialog> resolve false e permite reabrir', async () => {
    const el = await mount({ heading: 'Apagar?' });
    const { result: first } = await openAndWait(el);
    dialog(el).close();
    await expect(first).resolves.toBe(false);
    const { result: second } = await openAndWait(el);
    expect(second).not.toBe(first);
    expect(dialog(el).open).toBe(true);
    button(el, 'Confirmar').click();
    await expect(second).resolves.toBe(true);
  });

  it('remover o elemento com o diálogo aberto resolve false', async () => {
    const el = await mount({ heading: 'Apagar?' });
    const { result } = await openAndWait(el);
    el.remove();
    await expect(result).resolves.toBe(false);
  });

  it('open() logo depois de anexar, antes do primeiro render, abre o diálogo', async () => {
    const el = document.createElement('zc-confirm');
    el.setAttribute('heading', 'Apagar?');
    document.body.append(el);
    const result = el.open();
    expect(el.open()).toBe(result);
    await el.updateComplete;
    expect(dialog(el).open).toBe(true);
    expect(document.activeElement).toBe(button(el, 'Cancelar'));
    button(el, 'Cancelar').click();
    await expect(result).resolves.toBe(false);
  });

  it('mostra heading e message, e o <dialog> tem o heading como nome acessível', async () => {
    const el = await mount({ heading: 'Apagar o clipe?', message: 'Não dá para desfazer.' });
    expect(el.textContent).toContain('Apagar o clipe?');
    expect(el.textContent).toContain('Não dá para desfazer.');
    const labelledBy = dialog(el).getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent?.trim()).toBe(
      'Apagar o clipe?',
    );
  });

  it('dois elementos na página têm ids de título distintos', async () => {
    const a = await mount({ heading: 'A' });
    const b = await mount({ heading: 'B' });
    expect(dialog(a).getAttribute('aria-labelledby')).not.toBe(
      dialog(b).getAttribute('aria-labelledby'),
    );
  });
});
