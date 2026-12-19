import { createPool, schema } from '@zerocast/db';
import { LADDER, probe, type RenditionName } from '@zerocast/hls';
import { drizzle } from 'drizzle-orm/node-postgres';
import { tmpdir } from 'node:os';
import { assembleRun } from './assemble.js';
import { loadConfig } from './config.js';
import { convertRendition, type ConvertDeps } from './convert.js';
import { createEncoder } from './ffmpeg.js';
import { createR2Client, createR2Storage } from './r2.js';

export type WorkerEvent =
  | { runId: string; rendition: RenditionName }
  | { runId: string; action: 'assemble' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAMES = new Set<string>(LADDER.map((r) => r.name));

function parseEvent(event: unknown): WorkerEvent | null {
  const e = (event ?? {}) as Record<string, unknown>;
  if (typeof e['runId'] !== 'string' || !UUID.test(e['runId'])) return null;
  if (e['action'] === 'assemble') return { runId: e['runId'], action: 'assemble' };
  if (typeof e['rendition'] === 'string' && NAMES.has(e['rendition'])) {
    return { runId: e['runId'], rendition: e['rendition'] as RenditionName };
  }
  return null;
}

/**
 * Handler fino: valida o evento e despacha. Evento inválido é registrado e descartado (repetir não
 * adiantaria). Só erros inesperados (banco fora, inicialização) lançam, para a Lambda tentar de novo.
 */
export function createHandler(getDeps: () => Promise<ConvertDeps>) {
  return async (event: WorkerEvent): Promise<void> => {
    const parsed = parseEvent(event);
    if (!parsed) {
      console.error(`Evento inválido ignorado: ${JSON.stringify(event)}`);
      return;
    }
    const deps = await getDeps();
    if ('action' in parsed) await assembleRun(deps, parsed.runId);
    else await convertRendition(deps, parsed.runId, parsed.rendition);
  };
}

/** Teto de cada tentativa de conexão com o banco, como na API. */
const CONNECT_TIMEOUT_MS = 3000;

async function bootstrap(): Promise<ConvertDeps> {
  const config = await loadConfig();
  const pool = createPool(
    {
      connectionString: config.databaseUrl,
      max: 1,
      ssl: config.databaseUrl.includes('sslmode=require') ? true : undefined,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    },
    console,
  );
  return {
    db: drizzle(pool, { schema }),
    storage: createR2Storage(createR2Client(config.r2), config.r2.bucket),
    encoder: createEncoder(config.ffmpegPath),
    probe: (file) => probe(file, config.ffprobePath),
    now: () => new Date(),
    tmpDir: tmpdir(),
  };
}

// Uma única promessa: invocações na partida a frio esperam a mesma inicialização.
let ready: Promise<ConvertDeps> | undefined;

function getReady(): Promise<ConvertDeps> {
  if (!ready) {
    const attempt = bootstrap();
    ready = attempt;
    // Falha na inicialização: libera para a próxima invocação tentar de novo.
    attempt.catch(() => {
      if (ready === attempt) ready = undefined;
    });
  }
  return ready;
}

export const handler = createHandler(getReady);
