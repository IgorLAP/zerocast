import { describe, expect, it } from 'vitest';
import { srtToVtt } from './srt-to-vtt.js';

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
