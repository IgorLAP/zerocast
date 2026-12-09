import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ENV, type Env } from '../config/env.js';
import { SESSION_COOKIE, clearSessionCookies } from './session-cookie.js';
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
    const user = typeof token === 'string' && token ? await this.sessions.resolve(token) : null;
    if (!user) {
      clearSessionCookies(http.getResponse<Response>(), this.env);
      throw new UnauthorizedException({
        code: 'unauthenticated',
        message: 'Sua sessão expirou. Entre novamente.',
      });
    }
    (req as AuthenticatedRequest).user = user;
    return true;
  }
}
