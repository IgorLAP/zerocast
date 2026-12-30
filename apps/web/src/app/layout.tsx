import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AccountMenu } from '../components/account-menu';
import { DesignSystemElements } from '../components/design-system-elements';
import { SESSION_ATTR_SCRIPT } from '../lib/session-hint';
import '@zerocast/design-system/tokens.css';
import '@zerocast/design-system/components.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'zerocast', template: '%s · zerocast' },
  description: 'Curtas de animação em streaming adaptativo (HLS).',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // O atributo `data-session` do <html> não vem do servidor: o script o põe antes da pintura.
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        {/* Síncrono e antes do header: roda antes de ele ser pintado. Fica fora do <head> porque
            scripts injetados lá (Cypress, extensões do navegador) quebram a hidratação (#418). */}
        <script dangerouslySetInnerHTML={{ __html: SESSION_ATTR_SCRIPT }} />
        <header className="site-header">
          <Link href="/">zerocast</Link>
          <AccountMenu />
        </header>
        <main>{children}</main>
        <zc-toaster></zc-toaster>
        <DesignSystemElements />
      </body>
    </html>
  );
}
