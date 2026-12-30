import { z } from 'zod';

export const ENV = Symbol('ENV');

export interface Env {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  appBaseUrl: string;
  corsOrigins: string[];
  /**
   * `COOKIE_DOMAIN` (produção: `.zerocast.dev`): domínio do `zc_logged` e do `zc_session` antigo a
   * apagar. O `zc_session` novo nunca leva `Domain` e vale só para o host da API.
   */
  cookieDomain?: string;
  cookieSecure: boolean;
  originSecret?: string;
  /** Segredo do aviso ao site (`POST APP_BASE_URL/api/revalidate`, ADR 0020); sem ele, não avisa. */
  revalidateSecret?: string;
  mailer: 'resend' | 'log' | 'file';
  resendApiKey?: string;
  mailFrom: string;
  mailOutboxFile?: string;
  /** `fake` registra as chamadas em memória (dev/teste/e2e); `aws` invoca a Lambda do worker. */
  workerInvoker: 'aws' | 'fake';
  workerFunctionName?: string;
  /** Timeout (s) da Lambda do worker: base do vencimento das renditions `processing`. */
  workerTimeoutS: number;
  workerReservedConcurrency: number;
  /** Com o invoker `fake`, conclui as renditions com métricas sintéticas e fecha o run. */
  fakeWorkerAutocomplete: boolean;
}

const required = (message: string) => z.string({ error: message }).min(1, message);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3333),
    DATABASE_URL: required('obrigatória'),
    APP_BASE_URL: required('obrigatória'),
    CORS_ORIGINS: required('obrigatória')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim().replace(/\/+$/, ''))
          .filter(Boolean),
      )
      .refine((list) => list.length > 0, 'informe ao menos uma origem'),
    COOKIE_DOMAIN: z.string().optional(),
    COOKIE_SECURE: z.enum(['true', 'false']).default('true'),
    ORIGIN_SECRET: z.string().optional(),
    REVALIDATE_SECRET: z.string().optional(),
    MAILER: z.enum(['resend', 'log', 'file']).default('log'),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().default('zerocast <no-reply@zerocast.dev>'),
    MAIL_OUTBOX_FILE: z.string().optional(),
    WORKER_INVOKER: z.enum(['aws', 'fake']).optional(),
    WORKER_FUNCTION_NAME: z.string().optional(),
    WORKER_TIMEOUT_S: z.coerce.number().int().min(1).max(900).default(300),
    WORKER_RESERVED_CONCURRENCY: z.coerce.number().int().min(1).default(8),
    FAKE_WORKER_AUTOCOMPLETE: z.enum(['true', 'false']).default('false'),
  })
  .superRefine((value, ctx) => {
    const need = (name: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [name], message });
    if (value.NODE_ENV === 'production' && !value.ORIGIN_SECRET) {
      need('ORIGIN_SECRET', 'obrigatória em produção');
    }
    if (value.NODE_ENV === 'production' && !value.REVALIDATE_SECRET?.trim()) {
      need('REVALIDATE_SECRET', 'obrigatória em produção');
    }
    if (value.MAILER === 'resend' && !value.RESEND_API_KEY) {
      need('RESEND_API_KEY', 'obrigatória com MAILER=resend');
    }
    if (value.MAILER === 'file' && !value.MAIL_OUTBOX_FILE) {
      need('MAIL_OUTBOX_FILE', 'obrigatória com MAILER=file');
    }
    if (!value.WORKER_FUNCTION_NAME) {
      if (value.NODE_ENV === 'production') {
        need('WORKER_FUNCTION_NAME', 'obrigatória em produção');
      } else if (value.WORKER_INVOKER === 'aws') {
        need('WORKER_FUNCTION_NAME', 'obrigatória com WORKER_INVOKER=aws');
      }
    }
  });

/** Variáveis vazias (`FOO=`) valem como ausentes. */
function withoutEmpty(source: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(source).filter((entry): entry is [string, string] => !!entry[1]),
  );
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(withoutEmpty(source));
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Variáveis de ambiente inválidas:\n${problems.join('\n')}`);
  }
  const v = parsed.data;
  return {
    nodeEnv: v.NODE_ENV,
    port: v.API_PORT,
    databaseUrl: v.DATABASE_URL,
    appBaseUrl: v.APP_BASE_URL,
    corsOrigins: v.CORS_ORIGINS,
    cookieDomain: v.COOKIE_DOMAIN,
    cookieSecure: v.COOKIE_SECURE === 'true',
    originSecret: v.ORIGIN_SECRET,
    revalidateSecret: v.REVALIDATE_SECRET?.trim() || undefined,
    mailer: v.MAILER,
    resendApiKey: v.RESEND_API_KEY,
    mailFrom: v.MAIL_FROM,
    mailOutboxFile: v.MAIL_OUTBOX_FILE,
    workerInvoker: v.WORKER_INVOKER ?? (v.NODE_ENV === 'production' ? 'aws' : 'fake'),
    workerFunctionName: v.WORKER_FUNCTION_NAME,
    workerTimeoutS: v.WORKER_TIMEOUT_S,
    workerReservedConcurrency: v.WORKER_RESERVED_CONCURRENCY,
    fakeWorkerAutocomplete: v.FAKE_WORKER_AUTOCOMPLETE === 'true',
  };
}
