import { readFileSync } from 'node:fs';
import { classifyR2Action, measureCloudflare } from './cloudflare-metrics.js';

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../test/fixtures/guard/${name}.json`, import.meta.url), 'utf8'),
  );

const NOW = new Date('2026-12-19T12:34:56Z');

interface Request {
  url: string;
  init: RequestInit;
}

/** `fetch` falso: registra o pedido e responde com `body` (resposta gravada) e `status`. */
function fakeFetch(body: unknown, status = 200) {
  const requests: Request[] = [];
  const fetch = async (url: string | URL | globalThis.Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

describe('classifyR2Action', () => {
  it('segue a tabela oficial do R2', () => {
    for (const action of [
      'PutObject',
      'ListObjects',
      'UploadPart',
      'PutBucketCors',
      'ListBuckets',
    ]) {
      expect(classifyR2Action(action)).toBe('A');
    }
    for (const action of ['GetObject', 'HeadObject', 'HeadBucket', 'UsageSummary']) {
      expect(classifyR2Action(action)).toBe('B');
    }
    for (const action of ['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload']) {
      expect(classifyR2Action(action)).toBe('free');
    }
  });

  it('ação desconhecida conta como classe A (a mais restrita)', () => {
    expect(classifyR2Action('PutBucketWebsite')).toBe('A');
  });
});

describe('measureCloudflare', () => {
  it('consulta a API GraphQL da conta com o token, do 1º dia do mês UTC até agora', async () => {
    const fake = fakeFetch(fixture('cloudflare-r2-usage'));
    await measureCloudflare({ fetch: fake.fetch, token: 'tok', accountId: 'conta-1' }, NOW);

    expect(fake.requests).toHaveLength(1);
    const [{ url, init }] = fake.requests as [Request];
    expect(url).toBe('https://api.cloudflare.com/client/v4/graphql');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok');
    const body = JSON.parse(String(init.body)) as { query: string; variables: object };
    expect(body.query).toContain('r2StorageAdaptiveGroups');
    expect(body.query).toContain('r2OperationsAdaptiveGroups');
    expect(body.variables).toEqual({
      accountTag: 'conta-1',
      start: '2026-12-01T00:00:00.000Z',
      end: '2026-12-19T12:34:56.000Z',
    });
  });

  it('armazenamento = Σ por bucket do máximo de payload + metadados; operações por classe', async () => {
    const fake = fakeFetch(fixture('cloudflare-r2-usage'));
    const usage = await measureCloudflare(
      { fetch: fake.fetch, token: 'tok', accountId: 'conta-1' },
      NOW,
    );
    expect(usage).toEqual({
      storageBytes: 3_221_225_472 + 1_048_576 + 1_073_741_824,
      // PutObject + CompleteMultipartUpload + ListObjects + PutBucketWebsite (desconhecida)
      classA: 1200 + 10 + 40 + 7,
      classB: 90_000 + 500,
    });
  });

  it('erros do GraphQL viram exceção', async () => {
    const fake = fakeFetch(fixture('cloudflare-r2-error'));
    await expect(
      measureCloudflare({ fetch: fake.fetch, token: 'tok', accountId: 'conta-1' }, NOW),
    ).rejects.toThrow('not authorized for that account');
  });

  it('HTTP fora de 2xx vira exceção', async () => {
    const fake = fakeFetch({ success: false }, 403);
    await expect(
      measureCloudflare({ fetch: fake.fetch, token: 'tok', accountId: 'conta-1' }, NOW),
    ).rejects.toThrow('403');
  });

  it('conta não encontrada vira exceção (nunca mede zero por engano)', async () => {
    const fake = fakeFetch({ data: { viewer: { accounts: [] } }, errors: null });
    await expect(
      measureCloudflare({ fetch: fake.fetch, token: 'tok', accountId: 'conta-1' }, NOW),
    ).rejects.toThrow('conta-1');
  });
});
