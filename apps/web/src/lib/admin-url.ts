const DEFAULT_ADMIN_URL = 'https://admin.zerocast.dev';

/** URL do painel admin, sem barra final; sem a variável, a de produção. */
export function adminUrl(base: string | undefined = process.env.NEXT_PUBLIC_ADMIN_URL): string {
  return (base || DEFAULT_ADMIN_URL).replace(/\/+$/, '');
}

export const ADMIN_URL: string = adminUrl();
