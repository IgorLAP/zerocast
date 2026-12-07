import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { collectFiles } from './collect-files.js';

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('collectFiles', () => {
  it('retorna chaves relativas, ordenadas, com separador /', async () => {
    dir = mkdtempSync(join(tmpdir(), 'collect-'));
    mkdirSync(join(dir, '720p'));
    writeFileSync(join(dir, 'master.m3u8'), 'x');
    writeFileSync(join(dir, '720p', 'seg_00001.m4s'), 'x');
    const files = await collectFiles(dir);
    expect(files.map((f) => f.key)).toEqual(['720p/seg_00001.m4s', 'master.m3u8']);
    expect(files[0]?.filePath).toBe(join(dir, '720p', 'seg_00001.m4s'));
  });

  it('retorna lista vazia para diretório inexistente', async () => {
    dir = join(tmpdir(), 'collect-inexistente-zc');
    expect(await collectFiles(dir)).toEqual([]);
  });
});
