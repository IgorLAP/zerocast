import { S3Client } from '@aws-sdk/client-s3';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`variável de ambiente ${name} não definida (veja tools/media/.env.example)`);
  }
  return value;
}

/** Cliente R2 e bucket a partir das variáveis R2_* (mesmas do media:upload). */
export function createR2Client(): { client: S3Client; bucket: string } {
  const bucket = requireEnv('R2_BUCKET');
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${requireEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv('R2_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY'),
    },
  });
  return { client, bucket };
}
