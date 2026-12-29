import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageTitle } from '../../components/page-title';
import { ConfirmEmail } from './confirm-email';

export const metadata: Metadata = { title: 'Confirmar e-mail' };

export default function ConfirmPage() {
  return (
    <section className="zc-narrow">
      <PageTitle>Confirmar e-mail</PageTitle>
      <Suspense>
        <ConfirmEmail />
      </Suspense>
    </section>
  );
}
