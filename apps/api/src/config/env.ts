import { z } from 'zod';

export const ENV = Symbol('ENV');

export interface Env {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  appBaseUrl: string;
  corsOrigins: string[];
  cookieDomain?: string;
  cookieSecure: boolean;
  originSecret?: string;
  mailer: 'resend' | 'log' | 'file';
  resendApiKey?: string;
  mailFrom: string;
  mailOutboxFile?: string;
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
    MAILER: z.enum(['resend', 'log', 'file']).default('log'),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().default('zerocast <no-reply@zerocast.dev>'),
    MAIL_OUTBOX_FILE: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    const need = (name: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [name], message });
    if (value.NODE_ENV === 'production' && !value.ORIGIN_SECRET) {
      need('ORIGIN_SECRET', 'obrigatória em produção');
    }
    if (value.MAILER === 'resend' && !value.RESEND_API_KEY) {
      need('RESEND_API_KEY', 'obrigatória com MAILER=resend');
    }
    if (value.MAILER === 'file' && !value.MAIL_OUTBOX_FILE) {
      need('MAIL_OUTBOX_FILE', 'obrigatória com MAILER=file');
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
    mailer: v.MAILER,
    resendApiKey: v.RESEND_API_KEY,
    mailFrom: v.MAIL_FROM,
    mailOutboxFile: v.MAIL_OUTBOX_FILE,
  };
}
