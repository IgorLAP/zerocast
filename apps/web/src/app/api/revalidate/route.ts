import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { CATALOG_TAG } from '../../../lib/api/films';

/**
 * Revalidação sob demanda do catálogo (ADR 0020): a API chama esta rota depois de gravar um
 * filme. Só revalida o catálogo (nenhuma tag ou caminho vem de fora) e expira na hora, para a
 * primeira visita seguinte já ver o valor novo.
 */
export async function POST(request: Request): Promise<Response> {
  if (!authorized(request.headers.get('x-revalidate-secret'))) return reply(401);
  revalidateTag(CATALOG_TAG, { expire: 0 });
  return reply(204);
}

function authorized(received: string | null): boolean {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!secret || !received) return false;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(received);
  // timingSafeEqual lança com tamanhos diferentes.
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const reply = (status: number) =>
  new Response(null, { status, headers: { 'cache-control': 'no-store' } });
