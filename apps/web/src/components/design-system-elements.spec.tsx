import { cleanup, render, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => vi.fn());
vi.mock('@zerocast/design-system/elements', () => {
  loaded();
  return {};
});

import { DesignSystemElements } from './design-system-elements';

describe('DesignSystemElements', () => {
  afterEach(cleanup);

  it('no servidor não renderiza nada nem carrega os elementos', () => {
    expect(renderToStaticMarkup(<DesignSystemElements />)).toBe('');
    expect(loaded).not.toHaveBeenCalled();
  });

  it('no cliente carrega os Web Components depois de montar', async () => {
    const { container } = render(<DesignSystemElements />);
    expect(container.innerHTML).toBe('');
    await waitFor(() => expect(loaded).toHaveBeenCalledTimes(1));
  });

  it('falha ao carregar os Web Components vai para o console', async () => {
    vi.resetModules();
    vi.doMock('@zerocast/design-system/elements', () => {
      throw new Error('chunk perdido');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { DesignSystemElements: Fresh } = await import('./design-system-elements');
    render(<Fresh />);
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    const [message, reason] = error.mock.calls[0] ?? [];
    expect(message).toBe('Falha ao carregar os Web Components do Design System.');
    // O Vitest embrulha o erro da factory; o original vem em `cause`.
    expect(String((reason as Error).cause)).toContain('chunk perdido');
    error.mockRestore();
  });
});
