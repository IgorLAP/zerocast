'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Título da página; recebe o foco ao montar, para leitores de tela após a navegação. */
export function PageTitle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}
