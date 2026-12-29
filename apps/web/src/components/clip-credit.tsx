import type { DemoClip } from '@zerocast/contracts';

/**
 * Crédito de um clipe da demonstração: obra e licença com os seus links, autor e a indicação de
 * que o trecho foi modificado (a CC BY exige dizer se houve alteração).
 */
export function ClipCredit({ clip }: { clip: DemoClip }) {
  const { credit, license } = clip;
  return (
    <p className="zc-muted">
      Trecho de <a href={credit.url}>{credit.work}</a>, de {credit.author} (recortado e convertido).
      Licença <a href={license.url}>{license.name}</a>.
    </p>
  );
}
