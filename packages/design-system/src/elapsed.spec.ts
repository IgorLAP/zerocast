import { describe, expect, it } from 'vitest';
import { formatElapsed } from './elapsed.js';

const FROM = '2026-12-29T12:00:00Z';

describe('formatElapsed', () => {
  it('mostra segundos com um decimal e vírgula', () => {
    expect(formatElapsed(FROM, Date.parse('2026-12-29T12:00:12.34Z'))).toBe('12,3 s');
  });

  it('nunca fica negativo', () => {
    expect(formatElapsed(FROM, Date.parse('2026-12-29T11:59:50Z'))).toBe('0,0 s');
  });

  it('passa a minutos a partir de 60 s', () => {
    expect(formatElapsed(FROM, Date.parse('2026-12-29T12:01:05Z'))).toBe('1 min 05 s');
  });

  it('não arredonda para 60,0 s logo antes de virar minuto', () => {
    expect(formatElapsed(FROM, Date.parse('2026-12-29T12:00:59.96Z'))).toBe('59,9 s');
    expect(formatElapsed(FROM, Date.parse('2026-12-29T12:01:00Z'))).toBe('1 min 00 s');
  });

  it('trata data inválida como zero', () => {
    expect(formatElapsed('não é data', Date.parse(FROM))).toBe('0,0 s');
  });
});
