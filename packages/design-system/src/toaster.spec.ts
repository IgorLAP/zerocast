import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZcToaster } from './index.js';
import { LIVE_REGION_DELAY_MS } from './toaster.js';

/** Anexa e espera as regiões vivas estarem no DOM e prontas para anunciar. */
async function mount(): Promise<ZcToaster> {
  const el = document.createElement('zc-toaster');
  document.body.append(el);
  await el.updateComplete;
  vi.advanceTimersByTime(LIVE_REGION_DELAY_MS);
  return el;
}

function messages(root: Element | null): string[] {
  return [...(root?.querySelectorAll('.zc-toast__message') ?? [])].map(
    (node) => node.textContent ?? '',
  );
}

describe('<zc-toaster>', () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('está registrado como custom element', () => {
    expect(customElements.get('zc-toaster')).toBe(ZcToaster);
  });

  it('as regiões vivas existem vazias antes de qualquer mensagem', async () => {
    const el = await mount();
    expect(el.shadowRoot).toBeNull();
    const polite = el.querySelector('[role="status"]');
    const assertive = el.querySelector('[role="alert"]');
    expect(polite?.getAttribute('aria-live')).toBe('polite');
    expect(assertive?.getAttribute('aria-live')).toBe('assertive');
    expect(messages(el)).toEqual([]);
  });

  it('show() antes do primeiro render: as regiões nascem vazias e a mensagem entra depois', async () => {
    const el = document.createElement('zc-toaster');
    document.body.append(el);
    el.show('cedo');
    el.show('info cedo', { tone: 'info' });
    await el.updateComplete;
    const alert = el.querySelector('[role="alert"]');
    const status = el.querySelector('[role="status"]');
    expect(messages(alert)).toEqual([]);
    expect(messages(status)).toEqual([]);

    vi.advanceTimersByTime(LIVE_REGION_DELAY_MS);
    await el.updateComplete;
    expect(el.querySelector('[role="alert"]')).toBe(alert);
    expect(messages(alert)).toEqual(['cedo']);
    expect(messages(status)).toEqual(['info cedo']);
    // A duração conta a partir da entrega.
    vi.advanceTimersByTime(5999);
    await el.updateComplete;
    expect(messages(alert)).toEqual(['cedo']);
  });

  it('tirado da página antes de ficar pronto, entrega ao voltar', async () => {
    const el = document.createElement('zc-toaster');
    document.body.append(el);
    el.show('x');
    await el.updateComplete;
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    document.body.append(el);
    vi.advanceTimersByTime(LIVE_REGION_DELAY_MS);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
  });

  it('show() sem opções é erro: o texto entra na região role="alert"', async () => {
    const el = await mount();
    const alert = el.querySelector('[role="alert"]');
    el.show('x');
    await el.updateComplete;
    expect(el.querySelector('[role="alert"]')).toBe(alert);
    expect(messages(alert)).toEqual(['x']);
    expect(messages(el.querySelector('[role="status"]'))).toEqual([]);
  });

  it('tone "info" entra na região role="status"', async () => {
    const el = await mount();
    el.show('Enviado.', { tone: 'info' });
    await el.updateComplete;
    expect(messages(el.querySelector('[role="status"]'))).toEqual(['Enviado.']);
    expect(messages(el.querySelector('[role="alert"]'))).toEqual([]);
  });

  it('info some depois de 6 s por padrão', async () => {
    const el = await mount();
    el.show('x', { tone: 'info' });
    await el.updateComplete;
    vi.advanceTimersByTime(5999);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
    vi.advanceTimersByTime(1);
    await el.updateComplete;
    expect(messages(el)).toEqual([]);
  });

  it('erro some depois de 10 s por padrão', async () => {
    const el = await mount();
    el.show('x');
    await el.updateComplete;
    vi.advanceTimersByTime(9999);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
    vi.advanceTimersByTime(1);
    await el.updateComplete;
    expect(messages(el)).toEqual([]);
  });

  it('ponteiro sobre o toast pausa; ao sair, retoma com o tempo restante', async () => {
    const el = await mount();
    el.show('x', { durationMs: 1000 });
    await el.updateComplete;
    vi.advanceTimersByTime(400);
    const toast = el.querySelector('.zc-toast');
    toast?.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(5000);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
    toast?.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(599);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
    vi.advanceTimersByTime(1);
    await el.updateComplete;
    expect(messages(el)).toEqual([]);
  });

  it('foco dentro do toast pausa; ao sair, retoma com o tempo restante', async () => {
    const el = await mount();
    const outside = document.createElement('button');
    document.body.append(outside);
    el.show('x', { durationMs: 1000 });
    await el.updateComplete;
    vi.advanceTimersByTime(300);
    el.querySelector<HTMLButtonElement>('.zc-toast button')?.focus();
    vi.advanceTimersByTime(5000);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
    outside.focus();
    vi.advanceTimersByTime(699);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
    vi.advanceTimersByTime(1);
    await el.updateComplete;
    expect(messages(el)).toEqual([]);
  });

  it('ponteiro sai com o foco ainda dentro: continua pausado', async () => {
    const el = await mount();
    el.show('x', { durationMs: 1000 });
    await el.updateComplete;
    const toast = el.querySelector('.zc-toast');
    toast?.dispatchEvent(new MouseEvent('mouseenter'));
    el.querySelector<HTMLButtonElement>('.zc-toast button')?.focus();
    toast?.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(5000);
    await el.updateComplete;
    expect(messages(el)).toEqual(['x']);
  });

  it('respeita durationMs', async () => {
    const el = await mount();
    el.show('x', { durationMs: 1000 });
    await el.updateComplete;
    vi.advanceTimersByTime(1000);
    await el.updateComplete;
    expect(messages(el)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('"Fechar" remove o toast e cancela o temporizador', async () => {
    const el = await mount();
    el.show('a');
    el.show('b');
    await el.updateComplete;
    const close = el.querySelectorAll<HTMLButtonElement>('.zc-toast button');
    expect(close).toHaveLength(2);
    expect(close[0]?.textContent?.trim()).toBe('Fechar');
    expect(close[0]?.type).toBe('button');
    expect(close[0]?.classList.contains('zc-link-button')).toBe(true);
    close[0]?.click();
    await el.updateComplete;
    expect(messages(el)).toEqual(['b']);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('no máximo 3 visíveis: o 4º show remove o mais antigo', async () => {
    const el = await mount();
    el.show('1');
    el.show('2', { tone: 'info' });
    el.show('3');
    el.show('4');
    await el.updateComplete;
    expect(messages(el.querySelector('[role="alert"]'))).toEqual(['3', '4']);
    expect(messages(el.querySelector('[role="status"]'))).toEqual(['2']);
    expect(vi.getTimerCount()).toBe(3);
  });

  it('ao sair da página, cancela os temporizadores', async () => {
    const el = await mount();
    el.show('x');
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });
});
