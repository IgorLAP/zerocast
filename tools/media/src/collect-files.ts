import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface CollectedFile {
  key: string;
  filePath: string;
}

async function walk(root: string, rel: string, out: CollectedFile[]): Promise<void> {
  const entries = await readdir(join(root, rel), { withFileTypes: true });
  for (const entry of entries) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await walk(root, childRel, out);
    else if (entry.isFile()) out.push({ key: childRel, filePath: join(root, childRel) });
  }
}

/** Lista recursivamente os arquivos de `rootDir`; chaves relativas, ordenadas, sempre com '/'. */
export async function collectFiles(rootDir: string): Promise<CollectedFile[]> {
  const out: CollectedFile[] = [];
  try {
    await walk(rootDir, '', out);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return [];
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
