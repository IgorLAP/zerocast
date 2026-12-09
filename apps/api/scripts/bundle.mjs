// Empacota a API num único index.mjs + api.zip para a Lambda (nodejs24.x, arm64).
// esbuild sozinho descarta os metadados de decoradores que o Nest usa para injeção,
// por isso os .ts passam pelo @swc/core antes.
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { transform } from '@swc/core';
import { build } from 'esbuild';
import yazl from 'yazl';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'dist/lambda');
const outFile = resolve(outDir, 'index.mjs');
const zipFile = resolve(outDir, 'api.zip');
const MAX_BYTES = 10 * 1024 * 1024;

const swcDecorators = {
  name: 'swc-decorators',
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
      const { code } = await transform(await readFile(path, 'utf8'), {
        filename: path,
        sourceMaps: false,
        module: { type: 'es6' },
        jsc: {
          target: 'es2022',
          parser: { syntax: 'typescript', decorators: true },
          transform: { legacyDecorator: true, decoratorMetadata: true },
          keepClassNames: true,
        },
      });
      return { contents: code, loader: 'js' };
    });
  },
};

// Extensões de editor (ex.: Console Ninja) injetam um bloco build-hook em arquivos do node_modules;
// ele não pode entrar no pacote da Lambda.
const stripEditorHooks = {
  name: 'strip-editor-hooks',
  setup(b) {
    b.onLoad({ filter: /@nestjs[\\/]core[\\/]index\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const hook = /\/\* build-hook-start \*\/[\s\S]*?\/\* build-hook-end \*\//g;
      return { contents: source.replace(hook, ''), loader: 'js' };
    });
  },
};

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [resolve(root, 'src/lambda.ts')],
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
  external: [
    '@nestjs/microservices',
    '@nestjs/websockets',
    '@nestjs/websockets/socket-module',
    '@nestjs/microservices/microservices-module',
    'class-transformer/storage',
    'pg-native',
    '@aws-sdk/*',
  ],
  plugins: [stripEditorHooks, swcDecorators],
  logLevel: 'warning',
});

const { size } = await stat(outFile);
if (size > MAX_BYTES) {
  throw new Error(`index.mjs com ${(size / 1048576).toFixed(1)} MB passa do limite de 10 MB`);
}

const zip = new yazl.ZipFile();
zip.addFile(outFile, 'index.mjs');
zip.end();
await pipeline(zip.outputStream, createWriteStream(zipFile));

process.stdout.write(
  `index.mjs ${(size / 1048576).toFixed(2)} MB; api.zip ${((await stat(zipFile)).size / 1048576).toFixed(2)} MB
`,
);
