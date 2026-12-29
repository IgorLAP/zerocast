import type { DemoClip } from '@zerocast/contracts';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ClipCredit } from './clip-credit';

const clip: DemoClip = {
  slug: 'spring-clip',
  title: 'Spring (clipe)',
  durationSeconds: 20,
  posterPath: 'demo/posters/spring-clip.jpg',
  credit: {
    work: 'Spring',
    author: 'Blender Studio',
    url: 'https://studio.blender.org/films/spring/',
  },
  license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  retired: false,
};

describe('ClipCredit', () => {
  it('diz que o trecho foi modificado e liga a obra e a licença', () => {
    const { container } = render(<ClipCredit clip={clip} />);
    expect(container.textContent).toBe(
      'Trecho de Spring, de Blender Studio (recortado e convertido). Licença CC BY 4.0.',
    );
    expect(screen.getByRole('link', { name: 'Spring' }).getAttribute('href')).toBe(
      'https://studio.blender.org/films/spring/',
    );
    expect(screen.getByRole('link', { name: 'CC BY 4.0' }).getAttribute('href')).toBe(
      'https://creativecommons.org/licenses/by/4.0/',
    );
  });
});
