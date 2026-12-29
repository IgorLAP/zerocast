import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZcStatus } from './index.js';

const NOW = '2026-12-29T12:00:00Z';

async function mount(attrs: Record<string, string>): Promise<ZcStatus> {
  const el = document.createElement('zc-status') as ZcStatus;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

function time(el: ZcStatus): string | null {
  return el.querySelector('[aria-hidden="true"]')?.textContent?.trim() ?? null;
}

async function tick(el: ZcStatus, ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await el.updateComplete;
}

describe('<zc-status>', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('está registrado como custom element', () => {
    expect(customElements.get('zc-status')).toBe(ZcStatus);
  });

  it('renderiza em Light DOM', async () => {
    const el = await mount({ status: 'queued', label: 'Na fila' });
    expect(el.shadowRoot).toBeNull();
    expect(el.textContent?.trim()).toBe('Na fila');
  });

  it('sem started-at mostra só o rótulo e não liga intervalo', async () => {
    const el = await mount({ status: 'queued', label: 'Na fila' });
    expect(time(el)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('com started-at e sem finished-at, o tempo corre', async () => {
    const el = await mount({ status: 'processing', label: 'Convertendo', 'started-at': NOW });
    expect(time(el)).toBe('0,0 s');
    await tick(el, 1000);
    expect(time(el)).toBe('1,0 s');
  });

  it('o rótulo fica fora do tempo oculto para leitores de tela', async () => {
    const el = await mount({ status: 'processing', label: 'Convertendo', 'started-at': NOW });
    const hidden = el.querySelector('[aria-hidden="true"]');
    expect(hidden?.tagName).toBe('SPAN');
    expect(hidden?.textContent).not.toContain('Convertendo');
    expect(el.textContent).toContain('Convertendo');
  });

  it('com finished-at, fica fixo na diferença', async () => {
    const el = await mount({
      status: 'done',
      label: 'Pronto',
      'started-at': NOW,
      'finished-at': '2026-12-29T12:00:12.34Z',
    });
    expect(time(el)).toBe('12,3 s');
    await tick(el, 5000);
    expect(time(el)).toBe('12,3 s');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('trocar finished-at para vazio volta a correr', async () => {
    const el = await mount({
      status: 'done',
      label: 'Pronto',
      'started-at': NOW,
      'finished-at': '2026-12-29T12:00:02Z',
    });
    vi.setSystemTime(new Date('2026-12-29T12:00:10Z'));
    el.setAttribute('finished-at', '');
    el.setAttribute('status', 'processing');
    await el.updateComplete;
    expect(time(el)).toBe('10,0 s');
    await tick(el, 1000);
    expect(time(el)).toBe('11,0 s');
  });

  it('limpa o intervalo ao sair do DOM e o religa ao voltar', async () => {
    const el = await mount({ status: 'processing', label: 'Convertendo', 'started-at': NOW });
    expect(vi.getTimerCount()).toBe(1);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    document.body.append(el);
    expect(vi.getTimerCount()).toBe(1);
  });
});
