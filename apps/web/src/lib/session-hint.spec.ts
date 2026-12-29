import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SESSION_ATTR,
  SESSION_ATTR_SCRIPT,
  SESSION_CHANGED_EVENT,
  announceSessionChange,
  clearSessionHint,
  hasSessionHint,
  syncSessionAttr,
} from './session-hint';

afterEach(() => {
  document.cookie = 'zc_logged=; Max-Age=0; Path=/';
  document.documentElement.removeAttribute('data-session');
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

  it('SESSION_ATTR é data-session', () => {
    expect(SESSION_ATTR).toBe('data-session');
  });

  it('syncSessionAttr marca o <html> com a dica e desmarca sem ela', () => {
    const html = document.documentElement;
    document.cookie = 'zc_logged=1; Path=/';
    syncSessionAttr();
    expect(html.getAttribute('data-session')).toBe('1');
    document.cookie = 'zc_logged=; Max-Age=0; Path=/';
    syncSessionAttr();
    expect(html.hasAttribute('data-session')).toBe(false);
  });

  it('clearSessionHint desmarca o <html>', () => {
    document.cookie = 'zc_logged=1; Path=/';
    syncSessionAttr();
    clearSessionHint();
    expect(document.documentElement.hasAttribute('data-session')).toBe(false);
  });

  it('announceSessionChange sincroniza o <html> com a dica', () => {
    document.cookie = 'zc_logged=1; Path=/';
    announceSessionChange();
    expect(document.documentElement.getAttribute('data-session')).toBe('1');
  });

  it('o script inline tem o mesmo efeito que syncSessionAttr', () => {
    const html = document.documentElement;
    document.cookie = 'zc_logged=1; Path=/';
    new Function(SESSION_ATTR_SCRIPT)();
    expect(html.getAttribute('data-session')).toBe('1');
    document.cookie = 'zc_logged=; Max-Age=0; Path=/';
    new Function(SESSION_ATTR_SCRIPT)();
    expect(html.hasAttribute('data-session')).toBe(false);
  });
});
