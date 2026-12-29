import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  type CanActivateFn,
  Router,
  type RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import type { Me } from '@zerocast/contracts';
import { ApiClient, ApiError } from './api';
import { authGuard, sessionGuard } from './auth.guard';
import { leaveTo } from './navigation';
import { SessionService } from './session';
import { toastError } from './toast';

// jsdom não deixa trocar window.location: a saída para o login passa por leaveTo.
vi.mock('./navigation', () => ({ leaveTo: vi.fn() }));
vi.mock('./toast', () => ({ toastError: vi.fn() }));

const LOGIN_URL = 'https://zerocast.dev/entrar?next=https%3A%2F%2Fadmin.zerocast.dev';

const me = (role: Me['role']): Me => ({
  id: 'u1',
  email: 'ana@example.com',
  role,
  emailConfirmed: true,
});

function run(guard: CanActivateFn) {
  return TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
  );
}

describe('guards de sessão', () => {
  let get: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    get = vi.fn();
    vi.clearAllMocks();
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { get } }] });
  });

  describe('authGuard', () => {
    it('sem sessão (401) manda para o login do site com next codificado e nega', async () => {
      get.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Entre.'));

      await expect(run(authGuard)).resolves.toBe(false);

      expect(leaveTo).toHaveBeenCalledWith(LOGIN_URL);
    });

    it('papel user vai para /ativar', async () => {
      get.mockResolvedValue(me('user'));

      const result = await run(authGuard);

      expect(result).toBeInstanceOf(UrlTree);
      expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/ativar');
      expect(leaveTo).not.toHaveBeenCalled();
    });

    it.each(['admin', 'demo_admin'] as const)('papel %s entra', async (role) => {
      get.mockResolvedValue(me(role));

      await expect(run(authGuard)).resolves.toBe(true);
    });

    it('com a sessão já carregada não busca /me de novo', async () => {
      get.mockResolvedValue(me('admin'));
      await TestBed.inject(SessionService).load();
      get.mockClear();

      await expect(run(authGuard)).resolves.toBe(true);
      expect(get).not.toHaveBeenCalled();
    });

    it('falha que não é 401 nega sem redirecionar e avisa', async () => {
      get.mockRejectedValue(new ApiError(0, 'unknown', 'Sem servidor.'));

      await expect(run(authGuard)).resolves.toBe(false);

      expect(leaveTo).not.toHaveBeenCalled();
      expect(toastError).toHaveBeenCalledWith('Sem servidor.');
    });
  });

  describe('sessionGuard (/ativar)', () => {
    it('sem sessão manda para o login', async () => {
      get.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Entre.'));

      await expect(run(sessionGuard)).resolves.toBe(false);
      expect(leaveTo).toHaveBeenCalledWith(LOGIN_URL);
    });

    it.each(['user', 'demo_admin', 'admin'] as const)('papel %s entra', async (role) => {
      get.mockResolvedValue(me(role));

      await expect(run(sessionGuard)).resolves.toBe(true);
    });
  });
});
