import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('PageTitle', () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(cleanup);

  it('não rouba o foco no carregamento inicial, mas foca após navegação no cliente', async () => {
    const { PageTitle } = await import('./page-title');
    const first = render(<PageTitle>Primeira</PageTitle>);
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { name: 'Primeira' }));
    first.unmount();

    render(<PageTitle>Segunda</PageTitle>);
    const heading = screen.getByRole('heading', { name: 'Segunda' });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
  });
});
