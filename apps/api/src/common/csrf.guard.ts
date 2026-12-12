import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { ENV, type Env } from '../config/env.js';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const deny = () =>
  new ForbiddenException({ code: 'forbidden', message: 'Requisição não permitida.' });

/** Métodos de escrita exigem `Origin` permitida e, havendo corpo, JSON. */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!STATE_CHANGING.has(req.method)) return true;

    const origin = req.headers.origin;
    if (!origin || !this.env.corsOrigins.includes(origin)) throw deny();

    const hasBody =
      Number(req.headers['content-length'] ?? 0) > 0 || !!req.headers['transfer-encoding'];
    if (hasBody && !req.is('application/json')) throw deny();
    return true;
  }
}
