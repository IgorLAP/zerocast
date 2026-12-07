'use client';

import type { QualityLevel } from './hls-config';

interface Props {
  levels: QualityLevel[];
  value: number | 'auto';
  onChange: (level: number | 'auto') => void;
}

export function QualitySelect({ levels, value, onChange }: Props) {
  if (levels.length === 0) return null;
  return (
    <label>
      Qualidade{' '}
      <select
        value={String(value)}
        onChange={(event) => {
          const next = event.target.value;
          onChange(next === 'auto' ? 'auto' : Number(next));
        }}
      >
        <option value="auto">Automática</option>
        {levels.map((level) => (
          <option key={level.index} value={level.index}>
            {level.label}
          </option>
        ))}
      </select>
    </label>
  );
}
