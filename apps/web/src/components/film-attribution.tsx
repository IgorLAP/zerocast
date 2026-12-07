import type { FilmLicense } from '@zerocast/contracts';

export function FilmAttribution({ license }: { license: FilmLicense }) {
  return (
    <p>
      {license.credit}. Licença: <a href={license.url}>{license.name}</a>.
    </p>
  );
}
