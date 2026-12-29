import { ADMIN_URL } from './admin-url';

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isInternalPath(next: string): boolean {
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\');
}

/**
 * Destino no admin: o texto começa pela URL do admin seguida de fim, `/`, `?` ou `#`, e a origem
 * calculada pelo navegador é exatamente a do admin. As duas checagens juntas barram
 * `admin.zerocast.dev.evil.com`, `admin.zerocast.dev@evil.com`, `http://` e variações de caixa.
 */
function isAdminUrl(next: string, adminUrl: string): boolean {
  if (!next.startsWith(adminUrl) || !/^($|[/?#])/.test(next.slice(adminUrl.length))) {
    return false;
  }
  try {
    return new URL(next).origin === adminUrl;
  } catch {
    return false;
  }
}

/** Aceita caminhos internos ("/x") e URLs do painel admin; qualquer outra coisa vira "/". */
export function safeNext(next: string | null | undefined, adminUrl: string = ADMIN_URL): string {
  if (!next || CONTROL_CHARS.test(next)) return '/';
  if (isInternalPath(next) || isAdminUrl(next, adminUrl)) return next;
  return '/';
}
