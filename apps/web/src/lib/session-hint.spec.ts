import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SESSION_CHANGED_EVENT,
  announceSessionChange,
  clearSessionHint,
  hasSessionHint,
} from './session-hint';

afterEach(() => {
  document.cookie = 'zc_logged=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
});

describe('session-hint', () => {
  it('detecta o cookie zc_logged=1', () => {
    expect(hasSessionHint()).toBe(false);
    document.cookie = 'outro=1; Path=/';
    document.cookie = 'zc_logged=1; Path=/';
    expect(hasSessionHint()).toBe(true);
  });

  it('clearSessionHint expira o cookie no domínio atual e em .zerocast.dev', () => {
    const setter = vi.spyOn(document, 'cookie', 'set');
    clearSessionHint();
    const written = setter.mock.calls.map(([value]) => value);
    expect(written).toContain('zc_logged=; Max-Age=0; Path=/');
    expect(written).toContain('zc_logged=; Max-Age=0; Path=/; Domain=.zerocast.dev');
  });

  it('clearSessionHint apaga a dica', () => {
    document.cookie = 'zc_logged=1; Path=/';
    clearSessionHint();
    expect(hasSessionHint()).toBe(false);
  });

  it('announceSessionChange dispara o evento', () => {
    const listener = vi.fn();
    window.addEventListener(SESSION_CHANGED_EVENT, listener);
    announceSessionChange();
    window.removeEventListener(SESSION_CHANGED_EVENT, listener);
    expect(listener).toHaveBeenCalledOnce();
  });
});
