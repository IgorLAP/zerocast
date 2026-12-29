import type { Metadata } from 'next';
import { PageTitle } from '../../components/page-title';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: 'Criar conta' };

export default function RegisterPage() {
  return (
    <section className="zc-narrow">
      <PageTitle>Criar conta</PageTitle>
      <RegisterForm />
    </section>
  );
}
