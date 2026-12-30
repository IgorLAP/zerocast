import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@zerocast/design-system/tokens.css', () => ({}));
vi.mock('@zerocast/design-system/components.css', () => ({}));
vi.mock('./globals.css', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { SESSION_ATTR_SCRIPT } from '../lib/session-hint';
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

  it('marca a dica de sessão com um script síncrono no início do <body>, com o <head> vazio', () => {
    const html = renderToStaticMarkup(<RootLayout>conteúdo</RootLayout>);
    // No <head>, qualquer script injetado antes (Cypress, extensões) quebra a hidratação (#418).
    expect(html).toContain('<head></head>');
    expect(html).toContain(`<body><script>${SESSION_ATTR_SCRIPT}</script><header`);
  });

  it('tem template de título', () => {
    expect(metadata.title).toMatchObject({ template: '%s · zerocast' });
  });
});
