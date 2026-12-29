import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ENV, type Env } from '../config/env.js';
import { sessionTokens, setSessionCookies } from './session-cookie.js';
import { SessionsService, type SessionUser } from './sessions.service.js';

export type AuthenticatedRequest = Request & { user: SessionUser };
/** Requisição de rota com sessão opcional: `user` ausente para visitante. */
export type MaybeAuthenticatedRequest = Request & { user?: SessionUser };

/**
 * Usuário da sessão do cookie, ou `null`; renova o cookie quando a sessão desliza. Com mais de um
 * `zc_session` (o do host e o antigo do domínio pai), usa o primeiro que resolver.
 */
async function authenticate(
  context: ExecutionContext,
  sessions: SessionsService,
  env: Env,
): Promise<SessionUser | null> {
  const http = context.switchToHttp();
  const req = http.getRequest<Request>();
  const tokens = sessionTokens(req.headers.cookie);
  for (const token of tokens) {
    const session = await sessions.resolve(token);
    // Sem Set-Cookie para sessão inválida: uma requisição atrasada com o token de uma sessão já
    // encerrada apagaria o cookie da sessão nova que o navegador tem agora. Só logout e exclusão limpam.
    if (!session) continue;
    // Sessão deslizante: ao renovar no banco, o cookie também ganha a nova validade. Com dois
    // cookies, reemite mesmo sem renovar, para o navegador apagar o antigo do domínio pai.
    if (session.renewed || tokens.length > 1)
      setSessionCookies(http.getResponse<Response>(), token, session.expiresAt, env);
    return session.user;
  }
  return null;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = await authenticate(context, this.sessions, this.env);
    if (!user) {
      throw new UnauthorizedException({
        code: 'unauthenticated',
        message: 'Sua sessão expirou. Entre novamente.',
      });
    }
    context.switchToHttp().getRequest<AuthenticatedRequest>().user = user;
    return true;
  }
}

/** Nunca bloqueia: com sessão válida, preenche `req.user`; sem ela (ou inválida), segue como visitante. */
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = await authenticate(context, this.sessions, this.env);
    if (user) context.switchToHttp().getRequest<MaybeAuthenticatedRequest>().user = user;
    return true;
  }
}
