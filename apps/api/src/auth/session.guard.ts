import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ENV, type Env } from '../config/env.js';
import { SESSION_COOKIE, setSessionCookies } from './session-cookie.js';
import { SessionsService, type SessionUser } from './sessions.service.js';

export type AuthenticatedRequest = Request & { user: SessionUser };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[SESSION_COOKIE];
    const res = http.getResponse<Response>();
    const session = typeof token === 'string' && token ? await this.sessions.resolve(token) : null;
    if (!session || typeof token !== 'string') {
      // Sem Set-Cookie aqui: uma requisição atrasada com o token de uma sessão já encerrada
      // apagaria o cookie da sessão nova que o navegador tem agora. Só logout e exclusão limpam.
      throw new UnauthorizedException({
        code: 'unauthenticated',
        message: 'Sua sessão expirou. Entre novamente.',
      });
    }
    // Sessão deslizante: ao renovar no banco, o cookie também ganha a nova validade.
    if (session.renewed) setSessionCookies(res, token, session.expiresAt, this.env);
    (req as AuthenticatedRequest).user = session.user;
    return true;
  }
}
