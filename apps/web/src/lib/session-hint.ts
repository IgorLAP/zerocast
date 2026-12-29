const COOKIE = 'zc_logged';
const PROD_DOMAIN = '.zerocast.dev';

export const SESSION_CHANGED_EVENT = 'zc:session-changed';

/** Atributo do `<html>` que o CSS usa para escolher entre skeleton e "Entrar" antes do `/me`. */
export const SESSION_ATTR = 'data-session';

/**
 * Versão inline de `syncSessionAttr`, para rodar no `<head>` antes da primeira pintura
 * (o menu é renderizado no servidor, que não vê a dica).
 */
export const SESSION_ATTR_SCRIPT = `(function(){var h=document.documentElement;if(document.cookie.split('; ').indexOf('${COOKIE}=1')>-1){h.setAttribute('${SESSION_ATTR}','1')}else{h.removeAttribute('${SESSION_ATTR}')}})()`;

/** Dica não-HttpOnly de que há sessão; só serve para a UI decidir se vale chamar `/me`. */
export function hasSessionHint(): boolean {
  if (typeof document === 'undefined') return false;
  return hintIn(document);
}

function hintIn(doc: Document): boolean {
  return doc.cookie.split('; ').includes(`${COOKIE}=1`);
}

/** Apaga a dica no domínio atual e em `.zerocast.dev` (onde a API a define em produção). */
export function clearSessionHint(): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${COOKIE}=; Max-Age=0; Path=/`;
  document.cookie = `${COOKIE}=; Max-Age=0; Path=/; Domain=${PROD_DOMAIN}`;
  syncSessionAttr();
}

/** Põe ou tira `data-session="1"` no `<html>` conforme a dica. */
export function syncSessionAttr(doc: Document | undefined = globalThis.document): void {
  if (!doc) return;
  if (hintIn(doc)) doc.documentElement.setAttribute(SESSION_ATTR, '1');
  else doc.documentElement.removeAttribute(SESSION_ATTR);
}

/** Avisa o menu do cabeçalho de que a sessão mudou (login, logout, exclusão). */
export function announceSessionChange(): void {
  syncSessionAttr();
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}
