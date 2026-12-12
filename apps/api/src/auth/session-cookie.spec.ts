import type { Response } from 'express';
import { testEnv } from '../testing/test-env.js';
import { clearSessionCookies, setSessionCookies } from './session-cookie.js';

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

  it('define zc_session HttpOnly e zc_logged sem HttpOnly, com Domain em produção', () => {
    const { res, cookies } = fakeRes();
    const env = testEnv({ cookieSecure: true, cookieDomain: '.zerocast.dev' });
    setSessionCookies(res, 'tok', expires, env);
    const common = { secure: true, sameSite: 'lax', path: '/', domain: '.zerocast.dev', expires };
    expect(cookies).toEqual([
      { name: 'zc_session', value: 'tok', options: { ...common, httpOnly: true } },
      { name: 'zc_logged', value: '1', options: { ...common, httpOnly: false } },
    ]);
  });

  it('sem Domain em desenvolvimento', () => {
    const { res, cookies } = fakeRes();
    setSessionCookies(res, 'tok', expires, testEnv());
    expect(cookies[0]?.options).not.toHaveProperty('domain');
  });

  it('clearSessionCookies usa os mesmos atributos', () => {
    const { res, cookies } = fakeRes();
    clearSessionCookies(res, testEnv({ cookieDomain: '.zerocast.dev' }));
    expect(cookies.map((c) => c.name)).toEqual(['zc_session', 'zc_logged']);
    expect(cookies[1]?.options).toMatchObject({
      path: '/',
      domain: '.zerocast.dev',
      sameSite: 'lax',
    });
  });
});
