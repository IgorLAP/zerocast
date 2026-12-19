import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createR2Client, createR2Storage, type S3Sender } from './r2.js';

describe('createR2Storage', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerocast-r2-test-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  function fakeClient(response: object = {}) {
    const send = vi.fn().mockResolvedValue(response);
    return { client: { send } as unknown as S3Sender, send };
  }

  it('download grava o corpo do objeto no arquivo', async () => {
    const { client, send } = fakeClient({ Body: Readable.from([Buffer.from('vídeo')]) });
    const file = join(dir, 'source.mp4');
    await createR2Storage(client, 'bucket').download('demo/sources/x.mp4', file);
    expect(await readFile(file, 'utf8')).toBe('vídeo');
    const command = send.mock.calls[0]![0];
    expect(command).toBeInstanceOf(GetObjectCommand);
    expect(command.input).toEqual({ Bucket: 'bucket', Key: 'demo/sources/x.mp4' });
  });

  it('download sem corpo lança erro', async () => {
    const { client } = fakeClient({});
    await expect(
      createR2Storage(client, 'bucket').download('demo/sources/x.mp4', join(dir, 'f')),
    ).rejects.toThrow('Objeto vazio: demo/sources/x.mp4');
  });

  it('uploadDir envia cada arquivo com os cabeçalhos certos, playlist por último', async () => {
    await writeFile(join(dir, 'index.m3u8'), '#EXTM3U\n');
    await writeFile(join(dir, 'init.mp4'), 'init');
    await writeFile(join(dir, 'seg_00001.m4s'), 'segmento');
    const { client, send } = fakeClient();
    const result = await createR2Storage(client, 'bucket').uploadDir(dir, 'demo/runs/r/360p');

    expect(result).toEqual({ bytes: 8 + 4 + 8, files: 3 });
    const inputs = send.mock.calls.map(([command]) => {
      expect(command).toBeInstanceOf(PutObjectCommand);
      const { Bucket, Key, ContentType, CacheControl } = command.input;
      return { Bucket, Key, ContentType, CacheControl };
    });
    expect(inputs).toEqual([
      {
        Bucket: 'bucket',
        Key: 'demo/runs/r/360p/init.mp4',
        ContentType: 'video/mp4',
        CacheControl: 'public, max-age=31536000, immutable',
      },
      {
        Bucket: 'bucket',
        Key: 'demo/runs/r/360p/seg_00001.m4s',
        ContentType: 'video/iso.segment',
        CacheControl: 'public, max-age=31536000, immutable',
      },
      {
        Bucket: 'bucket',
        Key: 'demo/runs/r/360p/index.m3u8',
        ContentType: 'application/vnd.apple.mpegurl',
        CacheControl: 'public, max-age=60',
      },
    ]);
    expect(Buffer.from(send.mock.calls[1]![0].input.Body).toString()).toBe('segmento');
  });

  it('uploadDir com arquivo de tipo não suportado falha antes de enviar qualquer coisa', async () => {
    await writeFile(join(dir, 'init.mp4'), 'init');
    await writeFile(join(dir, 'ffmpeg.log'), 'log');
    const { client, send } = fakeClient();
    await expect(createR2Storage(client, 'bucket').uploadDir(dir, 'p')).rejects.toThrow(
      'Tipo de arquivo não suportado: p/ffmpeg.log',
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('put envia o texto com os cabeçalhos da chave', async () => {
    const { client, send } = fakeClient();
    await createR2Storage(client, 'bucket').put('m/demo-r/master.m3u8', '#EXTM3U\n');
    expect(send.mock.calls[0]![0].input).toEqual({
      Bucket: 'bucket',
      Key: 'm/demo-r/master.m3u8',
      Body: '#EXTM3U\n',
      ContentType: 'application/vnd.apple.mpegurl',
      CacheControl: 'public, max-age=60',
    });
  });

  it('createR2Client aponta para o endpoint da conta no R2', async () => {
    const client = createR2Client({
      accountId: 'conta',
      accessKeyId: 'id',
      secretAccessKey: 'segredo',
      bucket: 'bucket',
    });
    const endpoint = await client.config.endpoint?.();
    expect(endpoint?.hostname).toBe('conta.r2.cloudflarestorage.com');
    expect(await client.config.region()).toBe('auto');
  });
});
