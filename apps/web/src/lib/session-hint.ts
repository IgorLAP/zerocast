const COOKIE = 'zc_logged';
const PROD_DOMAIN = '.zerocast.dev';

export const SESSION_CHANGED_EVENT = 'zc:session-changed';

/** Dica não-HttpOnly de que há sessão; só serve para a UI decidir se vale chamar `/me`. */
export function hasSessionHint(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie.split('; ').includes(`${COOKIE}=1`);
}

/** Apaga a dica no domínio atual e em `.zerocast.dev` (onde a API a define em produção). */
export function clearSessionHint(): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${COOKIE}=; Max-Age=0; Path=/`;
  document.cookie = `${COOKIE}=; Max-Age=0; Path=/; Domain=${PROD_DOMAIN}`;
}

/** Avisa o menu do cabeçalho de que a sessão mudou (login, logout, exclusão). */
export function announceSessionChange(): void {
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}
