import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { collectFiles } from './collect-files.js';
import { headersFor } from './object-headers.js';

const OUT_ROOT = resolve(import.meta.dirname, '..', 'out')
  .split(sep)
  .join('/');
const ENV_FILE = resolve(import.meta.dirname, '..', '..', '..', '.env.local');
const MAX_SLUG_BYTES = 1.5 * 1024 ** 3;
const RESERVED_PREFIX = 'users/';

function fail(message: string): never {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) fail(`variável de ambiente ${name} não definida (veja .env.example)`);
  return value;
}

async function main(): Promise<void> {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

  const { values } = parseArgs({
    options: {
      slug: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const { slug } = values;
  const dryRun = values['dry-run'];
  if (!slug) fail('uso: media:upload --slug <slug> [--dry-run]');
  if (!/^[a-z0-9-]+$/.test(slug)) fail('slug deve conter apenas a-z, 0-9 e hífen');

  const masterKey = `m/${slug}/master.m3u8`;
  const catalog = (await collectFiles(`${OUT_ROOT}/catalog/${slug}`)).map((f) => ({
    ...f,
    key: `catalog/${slug}/${f.key}`,
  }));
  const master = (await collectFiles(`${OUT_ROOT}/m/${slug}`)).map((f) => ({
    ...f,
    key: `m/${slug}/${f.key}`,
  }));
  if (catalog.length === 0 || !master.some((f) => f.key === masterKey)) {
    fail(`nada para enviar de '${slug}'; rode media:encode antes`);
  }

  // Master por último: nunca existe um master apontando para qualidades ainda não enviadas.
  const files = [
    ...catalog,
    ...master.filter((f) => f.key !== masterKey),
    ...master.filter((f) => f.key === masterKey),
  ];

  for (const { key } of files) {
    if (key.startsWith(RESERVED_PREFIX))
      fail(`chave '${key}' usa o prefixo reservado '${RESERVED_PREFIX}'`);
    headersFor(key); // falha cedo para tipos não suportados, antes de enviar qualquer coisa
  }

  const sizes = await Promise.all(files.map((f) => stat(f.filePath).then((s) => s.size)));
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total > MAX_SLUG_BYTES) {
    fail(
      `'${slug}' tem ${(total / 1024 ** 3).toFixed(2)} GB, acima do limite de 1,5 GB (proteção da cota do bucket)`,
    );
  }

  if (dryRun) {
    for (const { key } of files) {
      const h = headersFor(key);
      console.log(
        `${key}\n    Content-Type: ${h.contentType}\n    Cache-Control: ${h.cacheControl}`,
      );
    }
    console.log(
      `Dry-run: ${files.length} arquivos, ${(total / 1024 ** 2).toFixed(1)} MB (nada enviado)`,
    );
    return;
  }

  const bucket = requireEnv('R2_BUCKET');
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${requireEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv('R2_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY'),
    },
  });

  for (const { key, filePath } of files) {
    const { contentType, cacheControl } = headersFor(key);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: await readFile(filePath),
        ContentType: contentType,
        CacheControl: cacheControl,
      }),
    );
    console.log(`enviado: ${key}`);
  }
  console.log(`Pronto: ${files.length} arquivos enviados para o bucket '${bucket}'`);
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
