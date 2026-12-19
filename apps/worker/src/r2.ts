import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { headersFor } from '@zerocast/hls';
import { createWriteStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { R2Config } from './config.js';

export interface Storage {
  download(key: string, file: string): Promise<void>;
  /** Envia os arquivos de `dir` (sem subpastas) para `{prefix}/{arquivo}`. */
  uploadDir(dir: string, prefix: string): Promise<{ bytes: number; files: number }>;
  put(key: string, body: string): Promise<void>;
}

export type S3Sender = Pick<S3Client, 'send'>;

/** Cliente S3 do R2, como o `media:upload`. */
export function createR2Client(config: R2Config): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
}

/** Storage no bucket do R2; cada objeto leva o `Content-Type` e o `Cache-Control` de `headersFor`. */
export function createR2Storage(client: S3Sender, bucket: string): Storage {
  async function putObject(key: string, body: string | Buffer): Promise<void> {
    const { contentType, cacheControl } = headersFor(key);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: cacheControl,
      }),
    );
  }

  return {
    async download(key, file) {
      const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!Body) throw new Error(`Objeto vazio: ${key}`);
      await pipeline(Body as Readable, createWriteStream(file));
    },

    async uploadDir(dir, prefix) {
      const entries = await readdir(dir, { withFileTypes: true });
      // Playlist por último: ela nunca aponta para um segmento ainda não enviado.
      const files = entries
        .filter((e) => e.isFile())
        .map((e) => e.name)
        .sort(
          (a, b) => Number(a.endsWith('.m3u8')) - Number(b.endsWith('.m3u8')) || a.localeCompare(b),
        );
      for (const name of files) headersFor(`${prefix}/${name}`); // falha cedo, antes de enviar algo
      let bytes = 0;
      for (const name of files) {
        const body = await readFile(join(dir, name));
        await putObject(`${prefix}/${name}`, body);
        bytes += body.length;
      }
      return { bytes, files: files.length };
    },

    put: putObject,
  };
}
