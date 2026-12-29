import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageTitle } from '../../components/page-title';
import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = { title: 'Nova senha' };

export default function ResetPasswordPage() {
  return (
    <section className="zc-narrow">
      <PageTitle>Nova senha</PageTitle>
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </section>
  );
}
