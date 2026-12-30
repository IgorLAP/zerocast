import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { Me } from '@zerocast/contracts';
import type { MockInstance } from 'vitest';
import { ApiClient, ApiError } from './api';
import { AuthFailureHandler, loginUrl } from './auth-failure';
import { leaveTo } from './navigation';
import { SessionService } from './session';

// jsdom não deixa trocar window.location: a saída para o login passa por leaveTo.
vi.mock('./navigation', () => ({ leaveTo: vi.fn() }));

const me = (role: Me['role']): Me => ({
  id: 'u1',
  email: 'ana@example.com',
  role,
  emailConfirmed: true,
});

describe('loginUrl', () => {
  it('leva o caminho do admin no next, codificado', () => {
    expect(loginUrl('/fila/abc?x=1')).toBe(
      `https://zerocast.dev/entrar?next=${encodeURIComponent('https://admin.zerocast.dev/fila/abc?x=1')}`,
    );
  });
});

describe('AuthFailureHandler', () => {
  let handler: AuthFailureHandler;
  let session: SessionService;
  let router: Router;
  let navigate: MockInstance<Router['navigateByUrl']>;

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: { get: vi.fn().mockResolvedValue(me('admin')) } },
      ],
    });
    session = TestBed.inject(SessionService);
    await session.load();
    router = TestBed.inject(Router);
    navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/fila/abc');
    handler = TestBed.inject(AuthFailureHandler);
  });

  it('401: sai para o login com o deep link atual e esquece a sessão', () => {
    expect(handler.handle(new ApiError(401, 'unauthenticated', 'Entre.'))).toBe(true);

    expect(leaveTo).toHaveBeenCalledWith(loginUrl('/fila/abc'));
    expect(session.me()).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('403: esquece a sessão em cache (o guard de /ativar busca /me de novo) e vai para /ativar', () => {
    expect(handler.handle(new ApiError(403, 'forbidden', 'Sem acesso.'))).toBe(true);

    expect(session.me()).toBeNull();
    expect(session.canWrite()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/ativar');
    expect(leaveTo).not.toHaveBeenCalled();
  });

  it.each([
    ['404', new ApiError(404, 'not_found', 'Não achei.')],
    ['500', new ApiError(500, 'internal', 'Falhou.')],
    ['rede', new ApiError(0, 'unknown', 'Sem conexão.')],
    ['erro qualquer', new Error('x')],
  ])('%s não é com ele: devolve false e não mexe em nada', (_name, error) => {
    expect(handler.handle(error)).toBe(false);

    expect(session.me()).toEqual(me('admin'));
    expect(leaveTo).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
