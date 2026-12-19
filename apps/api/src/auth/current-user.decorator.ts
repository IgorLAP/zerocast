import { type ExecutionContext, createParamDecorator } from '@nestjs/common';
import type { AuthenticatedRequest, MaybeAuthenticatedRequest } from './session.guard.js';
import type { SessionUser } from './sessions.service.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SessionUser =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().user,
);

/** Com `OptionalSessionGuard`: o usuário da sessão, ou `undefined` para visitante. */
export const OptionalUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SessionUser | undefined =>
    context.switchToHttp().getRequest<MaybeAuthenticatedRequest>().user,
);
