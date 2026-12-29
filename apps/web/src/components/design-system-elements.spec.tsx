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
});
