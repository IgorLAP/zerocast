import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import '@zerocast/design-system/tokens.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'zerocast', template: '%s · zerocast' },
  description: 'Curtas de animação em streaming adaptativo (HLS).',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <header className="site-header">
          <Link href="/">zerocast</Link>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
