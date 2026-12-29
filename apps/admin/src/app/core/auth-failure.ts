import { environment } from '../../environments/environment';

/**
 * Login do site com volta para `path` no admin (ex.: `/fila/abc`). O `safeNext` do site só
 * aceita a origem exata do admin seguida de caminho, query ou fragmento.
 */
export function loginUrl(path: string): string {
  return `${environment.webUrl}/entrar?next=${encodeURIComponent(environment.adminUrl + path)}`;
}
