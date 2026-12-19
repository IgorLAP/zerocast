import type { Metadata } from 'next';
import { PageTitle } from '../../components/page-title';
import { PipelineDemo } from './pipeline-demo';

export const metadata: Metadata = {
  title: 'Pipeline em ação',
  description: 'Converta um clipe em 4 qualidades e acompanhe o raio-x do pipeline ao vivo.',
};

export default function PipelineRoute() {
  return (
    <section>
      <PageTitle>Pipeline em ação</PageTitle>
      <PipelineDemo />
    </section>
  );
}
