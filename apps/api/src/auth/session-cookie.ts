import type { CookieOptions, Response } from 'express';
import type { Env } from '../config/env.js';

export const SESSION_COOKIE = 'zc_session';
export const LOGGED_COOKIE = 'zc_logged';

/** Atributos comuns; sem `domain`, o cookie vale só para o host que o criou (a API). */
function hostOnly(env: Env): CookieOptions {
  return { secure: env.cookieSecure, sameSite: 'lax', path: '/' };
}

/** No domínio pai (`COOKIE_DOMAIN`), quando configurado. */
function parentDomain(env: Env): CookieOptions {
  return { ...hostOnly(env), ...(env.cookieDomain && { domain: env.cookieDomain }) };
}

/**
 * `zc_session` (HttpOnly) só no host da API e `zc_logged=1` (dica para a UI, legível por JS) no
 * domínio pai. Com `COOKIE_DOMAIN`, apaga também o `zc_session` antigo criado no domínio pai.
 */
export function setSessionCookies(res: Response, token: string, expiresAt: Date, env: Env): void {
  res.cookie(SESSION_COOKIE, token, { ...hostOnly(env), httpOnly: true, expires: expiresAt });
  res.cookie(LOGGED_COOKIE, '1', { ...parentDomain(env), httpOnly: false, expires: expiresAt });
  if (env.cookieDomain) res.clearCookie(SESSION_COOKIE, { ...parentDomain(env), httpOnly: true });
}

export function clearSessionCookies(res: Response, env: Env): void {
  res.clearCookie(SESSION_COOKIE, { ...hostOnly(env), httpOnly: true });
  if (env.cookieDomain) res.clearCookie(SESSION_COOKIE, { ...parentDomain(env), httpOnly: true });
  res.clearCookie(LOGGED_COOKIE, { ...parentDomain(env), httpOnly: false });
}

/**
 * Todos os valores de `zc_session` do cabeçalho `Cookie`, na ordem e sem vazios. Durante a
 * transição o navegador pode mandar dois (o do host e o antigo do domínio pai); o `req.cookies`
 * do cookie-parser guardaria só o primeiro. Decodifica como o cookie-parser.
 */
export function sessionTokens(cookieHeader: string | undefined): string[] {
  if (!cookieHeader) return [];
  const tokens: string[] = [];
  for (const pair of cookieHeader.split(';')) {
    const eq = pair.indexOf('=');
    if (eq < 0 || pair.slice(0, eq).trim() !== SESSION_COOKIE) continue;
    let value = pair.slice(eq + 1).trim();
    if (value.length > 1 && value.startsWith('"') && value.endsWith('"'))
      value = value.slice(1, -1);
    if (!value) continue;
    try {
      tokens.push(decodeURIComponent(value));
    } catch {
      tokens.push(value);
    }
  }
  return tokens;
}
