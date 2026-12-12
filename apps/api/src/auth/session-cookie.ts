import type { CookieOptions, Response } from 'express';
import type { Env } from '../config/env.js';

export const SESSION_COOKIE = 'zc_session';
export const LOGGED_COOKIE = 'zc_logged';

function base(env: Env): CookieOptions {
  return {
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    ...(env.cookieDomain && { domain: env.cookieDomain }),
  };
}

/** `zc_session` (HttpOnly) e `zc_logged=1` (dica para a UI, legível por JS). */
export function setSessionCookies(res: Response, token: string, expiresAt: Date, env: Env): void {
  res.cookie(SESSION_COOKIE, token, { ...base(env), httpOnly: true, expires: expiresAt });
  res.cookie(LOGGED_COOKIE, '1', { ...base(env), httpOnly: false, expires: expiresAt });
}

export function clearSessionCookies(res: Response, env: Env): void {
  res.clearCookie(SESSION_COOKIE, { ...base(env), httpOnly: true });
  res.clearCookie(LOGGED_COOKIE, { ...base(env), httpOnly: false });
}
