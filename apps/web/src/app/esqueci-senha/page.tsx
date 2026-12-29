import type { Metadata } from 'next';
import { PageTitle } from '../../components/page-title';
import { ForgotPasswordForm } from './forgot-password-form';

export const metadata: Metadata = { title: 'Esqueci minha senha' };

export default function ForgotPasswordPage() {
  return (
    <section className="zc-narrow">
      <PageTitle>Esqueci minha senha</PageTitle>
      <ForgotPasswordForm />
    </section>
  );
}
