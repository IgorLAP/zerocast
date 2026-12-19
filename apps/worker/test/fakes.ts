import { schema, type Database } from '@zerocast/db';
import type { Rendition, RenditionName, SourceInfo } from '@zerocast/hls';
import { drizzle } from 'drizzle-orm/node-postgres';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import type { Encoder } from '../src/ffmpeg.js';
import type { Storage } from '../src/r2.js';
import { TEST_DATABASE_URL } from './setup-db.js';

export const NAMES: readonly RenditionName[] = ['1080p', '720p', '480p', '360p'];
export const NOW = new Date('2026-12-17T12:00:00Z');
/** Proporção de Sintel (2,35:1), para a altura das qualidades não sair do 16:9 por acaso. */
export const SOURCE: SourceInfo = { width: 1920, height: 818, fps: 24, durationSeconds: 30 };

export function testDatabase(): { db: Database; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 8 });
  return { db: drizzle(pool, { schema }), pool };
}

/** Cria um usuário, um run do clipe `clipSlug` e as 4 renditions `queued`. */
export async function newRun(db: Database, clipSlug = 'sintel-clip'): Promise<string> {
  const [user] = await db
    .insert(schema.users)
    .values({ email: `${crypto.randomUUID()}@x.y`, passwordHash: 'h' })
    .returning();
  const [run] = await db
    .insert(schema.pipelineRuns)
    .values({ userId: user!.id, clipSlug })
    .returning();
  await db
    .insert(schema.pipelineRenditions)
    .values(NAMES.map((name) => ({ runId: run!.id, name })));
  return run!.id;
}

/** Relógio que avança 1 s a cada leitura. */
export function clock(): () => Date {
  let ticks = 0;
  return () => new Date(NOW.getTime() + 1000 * ticks++);
}

export type StorageOp =
  | { op: 'download'; key: string }
  | { op: 'uploadDir'; prefix: string; files: string[] }
  | { op: 'put'; key: string; body: string };

/** Storage em memória: registra as operações em ordem; `fail` faz a operação indicada lançar. */
export class FakeStorage implements Storage {
  readonly ops: StorageOp[] = [];
  fail: Partial<Record<StorageOp['op'], Error>> = {};

  async download(key: string, file: string): Promise<void> {
    if (this.fail.download) throw this.fail.download;
    this.ops.push({ op: 'download', key });
    await writeFile(file, 'fonte');
  }

  async uploadDir(dir: string, prefix: string): Promise<{ bytes: number; files: number }> {
    if (this.fail.uploadDir) throw this.fail.uploadDir;
    const files = (await readdir(dir)).sort();
    const sizes = await Promise.all(files.map((f) => stat(join(dir, f)).then((s) => s.size)));
    this.ops.push({ op: 'uploadDir', prefix, files });
    return { bytes: sizes.reduce((a, b) => a + b, 0), files: files.length };
  }

  async put(key: string, body: string): Promise<void> {
    if (this.fail.put) throw this.fail.put;
    this.ops.push({ op: 'put', key, body });
  }

  count(op: StorageOp['op']): number {
    return this.ops.filter((o) => o.op === op).length;
  }
}

/** Encoder que escreve uma saída HLS falsa; `failFor` faz a qualidade indicada falhar. */
export class FakeEncoder implements Encoder {
  readonly calls: { name: RenditionName; fps: number }[] = [];
  failFor = new Map<RenditionName, Error>();
  /** Roda antes de escrever a saída (ex.: simular a trava disparando no meio da conversão). */
  during?: (r: Rendition) => Promise<void>;

  async encode(
    _input: string,
    outDir: string,
    r: Rendition,
    fps: number,
  ): Promise<{ segmentCount: number }> {
    this.calls.push({ name: r.name, fps });
    await this.during?.(r);
    const failure = this.failFor.get(r.name);
    if (failure) throw failure;
    const dir = join(outDir, r.name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'init.mp4'), 'init');
    await writeFile(join(dir, 'seg_00001.m4s'), 'segmento-1');
    await writeFile(join(dir, 'seg_00002.m4s'), 'segmento-2');
    await writeFile(join(dir, 'index.m3u8'), '#EXTM3U\n');
    return { segmentCount: 2 };
  }
}

export const fakeProbe = async (): Promise<SourceInfo> => SOURCE;

/**
 * Envolve `db` para que a `n`-ésima chamada a `method` depois de `arm()` lance uma vez
 * (queda do banco no meio do fluxo).
 */
export function flakyDatabase(db: Database, method: 'execute' | 'update', n = 1) {
  let armed = false;
  let calls = 0;
  const flaky = new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== method || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (armed && ++calls === n) {
          armed = false;
          throw new Error('conexão com o banco perdida');
        }
        return value.apply(target, args);
      };
    },
  });
  return { db: flaky, arm: () => (armed = true) };
}
