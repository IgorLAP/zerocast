import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@zerocast/design-system/tokens.css', () => ({}));
vi.mock('@zerocast/design-system/components.css', () => ({}));
vi.mock('./globals.css', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import RootLayout, { metadata } from './layout';

describe('layout raiz', () => {
  it('define lang pt-BR e envolve o conteúdo em <main>', () => {
    const html = renderToStaticMarkup(<RootLayout>conteúdo</RootLayout>);
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('<main>conteúdo</main>');
  });

  it('tem o <zc-toaster> no body, fora do <main>', () => {
    const html = renderToStaticMarkup(<RootLayout>conteúdo</RootLayout>);
    expect(html).toMatch(/<\/main><zc-toaster><\/zc-toaster><\/body>/);
  });

  it('tem template de título', () => {
    expect(metadata.title).toMatchObject({ template: '%s · zerocast' });
  });
});
