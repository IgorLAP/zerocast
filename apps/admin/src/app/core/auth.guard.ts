import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { Me } from '@zerocast/contracts';
import { environment } from '../../environments/environment';
import { errorMessage } from './api';
import { leaveTo } from './navigation';
import { SessionService } from './session';

/**
 * Sessão atual, buscando `GET /me` só na primeira vez. Sem sessão, sai para o login do site
 * (que volta para o admin) e devolve `null`. Falha de rede ou da API também nega e fica em
 * `session.loadFailure`, para a raiz mostrar a mensagem com "Tentar novamente" (`url`).
 */
async function requireSession(session: SessionService, url: string): Promise<Me | null> {
  try {
    const me = session.me() ?? (await session.load());
    session.loadFailure.set(null);
    if (!me) {
      const next = encodeURIComponent(environment.adminUrl);
      leaveTo(`${environment.webUrl}/entrar?next=${next}`);
    }
    return me;
  } catch (error) {
    session.loadFailure.set({ message: errorMessage(error), url });
    return null;
  }
}

/** Painel: nega por padrão; só `admin` e `demo_admin` entram, qualquer outro papel vai para `/ativar`. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  const me = await requireSession(session, state.url);
  if (!me) return false;
  return me.role === 'admin' || me.role === 'demo_admin' ? true : router.createUrlTree(['/ativar']);
};

/** `/ativar`: só exige sessão, qualquer papel. */
export const sessionGuard: CanActivateFn = async (_route, state) =>
  (await requireSession(inject(SessionService), state.url)) !== null;
