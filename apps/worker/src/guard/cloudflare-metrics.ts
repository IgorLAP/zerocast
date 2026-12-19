import { monthStart, type R2Usage } from './usage.js';

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

export interface CloudflareMetricsDeps {
  fetch: typeof fetch;
  token: string;
  accountId: string;
}

/** Tabela de preços do R2: operações classe A (escrita/listagem) e classe B (leitura). */
const CLASS_A = new Set([
  'ListBuckets',
  'PutBucket',
  'ListObjects',
  'PutObject',
  'CopyObject',
  'CompleteMultipartUpload',
  'CreateMultipartUpload',
  'ListMultipartUploads',
  'UploadPart',
  'UploadPartCopy',
  'ListParts',
  'PutBucketEncryption',
  'PutBucketCors',
  'PutBucketLifecycleConfiguration',
]);
const CLASS_B = new Set([
  'HeadBucket',
  'HeadObject',
  'GetObject',
  'UsageSummary',
  'GetBucketEncryption',
  'GetBucketLocation',
  'GetBucketCors',
  'GetBucketLifecycleConfiguration',
]);
const FREE = new Set(['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload']);

export function classifyR2Action(action: string): 'A' | 'B' | 'free' {
  if (CLASS_A.has(action)) return 'A';
  if (CLASS_B.has(action)) return 'B';
  if (FREE.has(action)) return 'free';
  // Ação fora da tabela conta como classe A, a cota mais apertada: na dúvida, trava antes.
  return 'A';
}

/** Todos os buckets da conta: máximo de armazenamento por bucket e requisições por ação. */
const QUERY = `query R2Usage($accountTag: string!, $start: Time!, $end: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      storage: r2StorageAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        dimensions { bucketName }
        max { payloadSize metadataSize }
      }
      operations: r2OperationsAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        dimensions { actionType }
        sum { requests }
      }
    }
  }
}`;

interface R2UsageResponse {
  data?: {
    viewer?: {
      accounts?: {
        storage: { max: { payloadSize: number; metadataSize: number } }[];
        operations: { dimensions: { actionType: string }; sum: { requests: number } }[];
      }[];
    };
  } | null;
  errors?: { message: string }[] | null;
}

/**
 * Consumo do mês do R2 na conta Cloudflare inteira, pela API GraphQL de analytics. O
 * armazenamento é o pico do mês (mais conservador que a média em GB-mês que o R2 cobra).
 */
export async function measureCloudflare(deps: CloudflareMetricsDeps, now: Date): Promise<R2Usage> {
  const response = await deps.fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${deps.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      query: QUERY,
      variables: {
        accountTag: deps.accountId,
        start: monthStart(now).toISOString(),
        end: now.toISOString(),
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`GraphQL da Cloudflare respondeu ${response.status}`);
  }
  const body = (await response.json()) as R2UsageResponse;
  if (body.errors?.length) {
    throw new Error(`GraphQL da Cloudflare: ${body.errors.map((e) => e.message).join('; ')}`);
  }
  const account = body.data?.viewer?.accounts?.[0];
  if (!account) {
    throw new Error(`Conta Cloudflare ${deps.accountId} não encontrada no GraphQL`);
  }

  const usage: R2Usage = { storageBytes: 0, classA: 0, classB: 0 };
  for (const { max } of account.storage) usage.storageBytes += max.payloadSize + max.metadataSize;
  for (const { dimensions, sum } of account.operations) {
    const kind = classifyR2Action(dimensions.actionType);
    if (kind === 'A') usage.classA += sum.requests;
    else if (kind === 'B') usage.classB += sum.requests;
  }
  return usage;
}
