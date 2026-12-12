'use client';

import { useEffect, useRef, type ReactNode } from 'react';

// A primeira montagem é a do carregamento inicial do documento; não rouba o foco.
let initialLoadDone = false;

/** Título da página; recebe o foco só após navegação no cliente, para leitores de tela. */
export function PageTitle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (initialLoadDone) ref.current?.focus();
    initialLoadDone = true;
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}
