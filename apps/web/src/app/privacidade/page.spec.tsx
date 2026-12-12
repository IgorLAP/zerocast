import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PrivacyPage, { metadata } from './page';

describe('/privacidade', () => {
  it('cobre os pontos da política', () => {
    const html = renderToStaticMarkup(<PrivacyPage />);
    for (const text of [
      'AWS',
      'Neon',
      'Resend',
      'Vercel',
      'Cloudflare',
      'Minha conta',
      'GitHub',
      'hash da senha',
      'resumo criptográfico (hash) do seu e-mail e do seu IP',
    ]) {
      expect(html).toContain(text);
    }
    expect(metadata.title).toBe('Política de privacidade');
  });
});
