import { describe, expect, it } from 'vitest';
import { parseSubsArg } from './subs-arg.js';

describe('parseSubsArg', () => {
  it('aceita idiomas válidos', () => {
    expect(parseSubsArg('pt=a.srt')).toEqual({ lang: 'pt', path: 'a.srt' });
    expect(parseSubsArg('pt-BR=C:/x/a=b.vtt')).toEqual({ lang: 'pt-BR', path: 'C:/x/a=b.vtt' });
  });

  it('rejeita valores malformados', () => {
    for (const bad of ['pt', '=a.srt', 'pt=']) {
      expect(() => parseSubsArg(bad)).toThrow('--subs inválido');
    }
  });

  it('rejeita idioma que escaparia de subs/', () => {
    for (const bad of ['../x=a.srt', 'a/b=a.srt', 'PT=a.srt', 'p=a.srt', 'pt-=a.srt']) {
      expect(() => parseSubsArg(bad)).toThrow('idioma inválido');
    }
  });
});
