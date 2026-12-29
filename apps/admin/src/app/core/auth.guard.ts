import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { Me } from '@zerocast/contracts';
import { environment } from '../../environments/environment';
import { errorMessage } from './api';
import { leaveTo } from './navigation';
import { SessionService } from './session';
import { toastError } from './toast';

/**
 * Sessão atual, buscando `GET /me` só na primeira vez. Sem sessão, sai para o login do site
 * (que volta para o admin) e devolve `null`; falha de rede ou da API também nega, com toast.
 */
async function requireSession(session: SessionService): Promise<Me | null> {
  try {
    const me = session.me() ?? (await session.load());
    if (!me) {
      const next = encodeURIComponent(environment.adminUrl);
      leaveTo(`${environment.webUrl}/entrar?next=${next}`);
    }
    return me;
  } catch (error) {
    void toastError(errorMessage(error));
    return null;
  }
}

/** Painel: `admin` e `demo_admin` entram; `user` vai para `/ativar`. */
export const authGuard: CanActivateFn = async () => {
  const session = inject(SessionService);
  const router = inject(Router);
  const me = await requireSession(session);
  if (!me) return false;
  return me.role === 'user' ? router.createUrlTree(['/ativar']) : true;
};

/** `/ativar`: só exige sessão, qualquer papel. */
export const sessionGuard: CanActivateFn = async () =>
  (await requireSession(inject(SessionService))) !== null;
