import type { DemoClip } from '@zerocast/contracts';

/** Crédito de um clipe da demonstração: obra, autor e licença, cada um com o seu link. */
export function ClipCredit({ clip }: { clip: DemoClip }) {
  const { credit, license } = clip;
  return (
    <p className="zc-muted">
      <a href={credit.url}>{credit.work}</a>, de {credit.author} — licença{' '}
      <a href={license.url}>{license.name}</a>
    </p>
  );
}
