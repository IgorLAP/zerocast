import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles, RolesGuard } from './roles.guard.js';

class Handlers {
  @Roles('admin')
  adminOnly(): void {}
  open(): void {}
}

function contextFor(handler: () => void, role?: string): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => Handlers,
    switchToHttp: () => ({ getRequest: () => (role ? { user: { role } } : {}) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());
  const proto = Handlers.prototype;

  it('permite o papel listado', () => {
    expect(guard.canActivate(contextFor(proto.adminOnly, 'admin'))).toBe(true);
  });

  it('nega papel fora da lista com 403 forbidden', () => {
    expect(() => guard.canActivate(contextFor(proto.adminOnly, 'demo_admin'))).toThrow(
      expect.objectContaining({
        response: {
          code: 'forbidden',
          message: 'Ação disponível apenas para o administrador.',
        },
      }),
    );
  });

  it('sem usuário na requisição → 401 unauthenticated', () => {
    expect(() => guard.canActivate(contextFor(proto.adminOnly))).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code: 'unauthenticated' }) }),
    );
  });

  it('sem @Roles, qualquer usuário passa', () => {
    expect(guard.canActivate(contextFor(proto.open, 'user'))).toBe(true);
  });
});
