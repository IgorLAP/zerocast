// Empacota cada handler do app num index.mjs + {nome}.zip para a Lambda (nodejs24.x, arm64).
// Sem decoradores aqui, então o esbuild sozinho basta (a API precisa do swc antes).
// O SDK da AWS fica de fora: o runtime nodejs24.x já traz o v3.
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import yazl from 'yazl';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = resolve(root, 'dist/lambda');
const MAX_BYTES = 10 * 1024 * 1024;

/** Um zip por função: cada Lambda leva só o próprio código (a guard não carrega FFmpeg nem S3). */
const ENTRIES = [
  { name: 'worker', entry: 'src/handler.ts' },
  { name: 'guard', entry: 'src/guard/handler.ts' },
];

await rm(outRoot, { recursive: true, force: true });

for (const { name, entry } of ENTRIES) {
  const outDir = resolve(outRoot, name);
  const outFile = resolve(outDir, 'index.mjs');
  const zipFile = resolve(outRoot, `${name}.zip`);
  await mkdir(outDir, { recursive: true });

  await build({
    entryPoints: [resolve(root, entry)],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    minify: false,
    legalComments: 'none',
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
    external: ['pg-native', '@aws-sdk/*'],
    logLevel: 'warning',
  });

  const { size } = await stat(outFile);
  const bundle = await readFile(outFile, 'utf8');
  if (/console-ninja/i.test(bundle)) {
    throw new Error(
      'O bundle contém código da extensão Console Ninja (injetado no node_modules). Desative o hook de Node da extensão e rode "pnpm install --force" antes de gerar o pacote.',
    );
  }
  if (size > MAX_BYTES) {
    throw new Error(
      `${name}/index.mjs com ${(size / 1048576).toFixed(1)} MB passa do limite de 10 MB`,
    );
  }

  const zip = new yazl.ZipFile();
  zip.addFile(outFile, 'index.mjs', { mtime: new Date(0) });
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(zipFile));

  process.stdout.write(
    `${name}: index.mjs ${(size / 1048576).toFixed(2)} MB; ${name}.zip ${((await stat(zipFile)).size / 1024).toFixed(1)} KB\n`,
  );
}
