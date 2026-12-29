import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { environment } from '../../environments/environment';
import { ApiError } from './api';
import { leaveTo } from './navigation';
import { SessionService } from './session';

/**
 * Login do site com volta para `path` no admin (ex.: `/fila/abc`). O `safeNext` do site só
 * aceita a origem exata do admin seguida de caminho, query ou fragmento.
 */
export function loginUrl(path: string): string {
  return `${environment.webUrl}/entrar?next=${encodeURIComponent(environment.adminUrl + path)}`;
}

/**
 * Sessão perdida no meio de uma busca do painel (ex.: a pessoa saiu do modo demonstração na
 * /conta do site e voltou à aba do admin). Comum às telas que fazem polling.
 */
@Injectable({ providedIn: 'root' })
export class AuthFailureHandler {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  /**
   * `true` quando tratou o erro, e quem chamou deve parar o ciclo:
   * - 401: sai para o login do site, que volta para a tela atual;
   * - 403: esquece a sessão em cache e vai para `/ativar`, cujo guard busca `GET /me` de novo.
   *
   * Qualquer outro erro devolve `false` e segue o tratamento da tela.
   */
  handle(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    if (error.status === 401) {
      this.session.clear();
      leaveTo(loginUrl(this.router.url));
      return true;
    }
    if (error.status === 403) {
      this.session.clear();
      void this.router.navigateByUrl('/ativar');
      return true;
    }
    return false;
  }
}
