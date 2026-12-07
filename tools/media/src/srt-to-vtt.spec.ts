import { describe, expect, it } from 'vitest';
import { normalizeVtt, srtToVtt } from './srt-to-vtt.js';

describe('srtToVtt', () => {
  it('converte vírgula em ponto e adiciona o cabeçalho', () => {
    expect(srtToVtt('1\n00:00:01,000 --> 00:00:02,500\nOlá\n')).toBe(
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nOlá\n',
    );
  });

  it('aceita CRLF e remove BOM', () => {
    expect(srtToVtt('﻿1\r\n00:00:01,000 --> 00:00:02,500\r\nOlá\r\n')).toBe(
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nOlá\n',
    );
  });
});

describe('normalizeVtt', () => {
  it('remove BOM e converte CRLF sem mexer no conteúdo', () => {
    const input = '﻿WEBVTT\r\n\r\n00:00:01.000 --> 00:00:02.000\r\nOi\r\n';
    expect(normalizeVtt(input)).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOi\n');
  });
});
