import { timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { ENV, type Env } from '../config/env.js';

/** Só aceita requisições que passaram pelo CloudFront (`x-origin-secret`). */
@Injectable()
export class OriginSecretGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = this.env.originSecret;
    if (!secret) return true;
    const sent = context.switchToHttp().getRequest<Request>().headers['x-origin-secret'];
    const a = Buffer.from(typeof sent === 'string' ? sent : '');
    const b = Buffer.from(secret);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForbiddenException({ code: 'forbidden', message: 'Acesso negado.' });
    }
    return true;
  }
}
