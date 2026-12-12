import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@zerocast/contracts';
import type { AuthenticatedRequest } from './session.guard.js';

const ROLES_KEY = 'roles';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Exige `req.user` (rodar depois do `SessionGuard`) com papel dentre os de `@Roles`. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    const user = context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>().user;
    if (!user) {
      throw new UnauthorizedException({
        code: 'unauthenticated',
        message: 'Sua sessão expirou. Entre novamente.',
      });
    }
    if (!roles.includes(user.role)) {
      throw new ForbiddenException({
        code: 'forbidden',
        message: 'Ação disponível apenas para o administrador.',
      });
    }
    return true;
  }
}
