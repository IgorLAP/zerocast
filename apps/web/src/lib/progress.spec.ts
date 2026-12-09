import { describe, expect, it } from 'vitest';
import { formatTimestamp, isInProgress } from './progress';

const at = (positionSeconds: number) => ({
  filmSlug: 's',
  positionSeconds,
  durationSeconds: 100,
  updatedAt: '2026-01-01T00:00:00Z',
});

describe('isInProgress', () => {
  it('4% não, 5% e 50% sim, 95% não', () => {
    expect(isInProgress(at(4))).toBe(false);
    expect(isInProgress(at(5))).toBe(true);
    expect(isInProgress(at(50))).toBe(true);
    expect(isInProgress(at(95))).toBe(false);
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
