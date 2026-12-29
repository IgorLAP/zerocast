import type { Metadata } from 'next';
import { PageTitle } from '../../components/page-title';
import { AccountPage } from './account-page';

export const metadata: Metadata = { title: 'Minha conta' };

export default function AccountRoute() {
  return (
    <section className="zc-narrow">
      <PageTitle>Minha conta</PageTitle>
      <AccountPage />
    </section>
  );
}
