import type { Response } from 'express';
import { testEnv } from '../testing/test-env.js';
import { clearSessionCookies, sessionTokens, setSessionCookies } from './session-cookie.js';

function fakeRes() {
  const cookies: { name: string; value?: string; options: Record<string, unknown> }[] = [];
  const res = {
    cookie: (name: string, value: string, options: Record<string, unknown>) =>
      cookies.push({ name, value, options }),
    clearCookie: (name: string, options: Record<string, unknown>) =>
      cookies.push({ name, options }),
  };
  return { res: res as unknown as Response, cookies };
}

describe('session-cookie', () => {
  const expires = new Date('2030-01-01T00:00:00Z');
  const prod = () => testEnv({ cookieSecure: true, cookieDomain: '.zerocast.dev' });

  it('em produção: zc_session só no host, zc_logged no domínio pai e apaga o zc_session antigo', () => {
    const { res, cookies } = fakeRes();
    setSessionCookies(res, 'tok', expires, prod());
    const common = { secure: true, sameSite: 'lax', path: '/' };
    expect(cookies).toEqual([
      { name: 'zc_session', value: 'tok', options: { ...common, httpOnly: true, expires } },
      {
        name: 'zc_logged',
        value: '1',
        options: { ...common, domain: '.zerocast.dev', httpOnly: false, expires },
      },
      {
        name: 'zc_session',
        options: { ...common, domain: '.zerocast.dev', httpOnly: true },
      },
    ]);
  });

  it('sem cookieDomain (desenvolvimento): dois cookies, nenhum com Domain', () => {
    const { res, cookies } = fakeRes();
    setSessionCookies(res, 'tok', expires, testEnv());
    expect(cookies.map((c) => c.name)).toEqual(['zc_session', 'zc_logged']);
    for (const c of cookies) expect(c.options).not.toHaveProperty('domain');
  });

  it('clearSessionCookies apaga zc_session do host, zc_session do domínio pai e zc_logged', () => {
    const { res, cookies } = fakeRes();
    clearSessionCookies(res, prod());
    expect(cookies).toEqual([
      { name: 'zc_session', options: { secure: true, sameSite: 'lax', path: '/', httpOnly: true } },
      {
        name: 'zc_session',
        options: {
          secure: true,
          sameSite: 'lax',
          path: '/',
          domain: '.zerocast.dev',
          httpOnly: true,
        },
      },
      {
        name: 'zc_logged',
        options: {
          secure: true,
          sameSite: 'lax',
          path: '/',
          domain: '.zerocast.dev',
          httpOnly: false,
        },
      },
    ]);
  });

  it('clearSessionCookies sem cookieDomain: só zc_session e zc_logged do host', () => {
    const { res, cookies } = fakeRes();
    clearSessionCookies(res, testEnv());
    expect(cookies.map((c) => c.name)).toEqual(['zc_session', 'zc_logged']);
    for (const c of cookies) expect(c.options).not.toHaveProperty('domain');
  });

  describe('sessionTokens', () => {
    it('devolve todos os zc_session na ordem', () => {
      expect(sessionTokens('a=1; zc_session=x; zc_session=y')).toEqual(['x', 'y']);
    });

    it('sem cabeçalho → []', () => {
      expect(sessionTokens(undefined)).toEqual([]);
    });

    it('ignora vazios, nomes parecidos e decodifica como o cookie-parser', () => {
      expect(
        sessionTokens(
          'zc_session=; xzc_session=n; zc_sessionx=n;zc_session="q%2Bw" ; zc_session=%E0',
        ),
      ).toEqual(['q+w', '%E0']);
    });
  });
});
