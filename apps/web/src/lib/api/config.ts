/** URL base da API, sem barra final. */
export function apiBaseUrl(base: string | undefined = process.env.NEXT_PUBLIC_API_BASE_URL): string {
  if (!base) {
    throw new Error('NEXT_PUBLIC_API_BASE_URL não configurada');
  }
  return base.replace(/\/+$/, '');
}
