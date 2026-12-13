import { describe, expect, it } from 'vitest';
import { formatTimestamp, isInProgress } from './progress';

const at = (positionSeconds: number, durationSeconds = 888) => ({
  filmSlug: 's',
  positionSeconds,
  durationSeconds,
  updatedAt: '2026-01-01T00:00:00Z',
});

describe('isInProgress', () => {
  it('filme comum: a partir de 10 s, até antes de 95%', () => {
    expect(isInProgress(at(9))).toBe(false);
    expect(isInProgress(at(10))).toBe(true);
    expect(isInProgress(at(30))).toBe(true);
    expect(isInProgress(at(843))).toBe(true);
    expect(isInProgress(at(844))).toBe(false);
  });
  it('filme longo não exige 5% para retomar', () => {
    expect(isInProgress(at(10, 7200))).toBe(true);
  });
  it('vídeo curto (menos de 200 s): basta 5% da duração', () => {
    expect(isInProgress(at(0.3, 8))).toBe(false);
    expect(isInProgress(at(0.4, 8))).toBe(true);
    expect(isInProgress(at(4, 8))).toBe(true);
    expect(isInProgress(at(7.6, 8))).toBe(false);
  });
  it('duração zero não está em andamento', () => {
    expect(isInProgress({ ...at(0), durationSeconds: 0 })).toBe(false);
  });
});

describe('formatTimestamp', () => {
  it('formata minutos e horas', () => {
    expect(formatTimestamp(754)).toBe('12:34');
    expect(formatTimestamp(3725)).toBe('1:02:05');
    expect(formatTimestamp(5)).toBe('0:05');
    expect(formatTimestamp(-3)).toBe('0:00');
  });
});
