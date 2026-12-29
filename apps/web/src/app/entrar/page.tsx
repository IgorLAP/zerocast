import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageTitle } from '../../components/page-title';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Entrar' };

export default function LoginPage() {
  return (
    <section className="zc-narrow">
      <PageTitle>Entrar</PageTitle>
      <Suspense>
        <LoginForm />
      </Suspense>
    </section>
  );
}
