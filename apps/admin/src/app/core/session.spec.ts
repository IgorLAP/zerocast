import { TestBed } from '@angular/core/testing';
import type { Me } from '@zerocast/contracts';
import { ApiClient, ApiError } from './api';
import { SessionService } from './session';

const me = (role: Me['role']): Me => ({
  id: 'u1',
  email: 'ana@example.com',
  role,
  emailConfirmed: true,
});

describe('SessionService', () => {
  let get: ReturnType<typeof vi.fn>;
  let session: SessionService;

  beforeEach(() => {
    get = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { get } }] });
    session = TestBed.inject(SessionService);
  });

  it('load() busca /me e guarda a sessão', async () => {
    get.mockResolvedValue(me('admin'));

    await expect(session.load()).resolves.toEqual(me('admin'));

    expect(get).toHaveBeenCalledWith('/me');
    expect(session.me()).toEqual(me('admin'));
  });

  it('clear() esquece a sessão em cache', async () => {
    get.mockResolvedValue(me('admin'));
    await session.load();

    session.clear();

    expect(session.me()).toBeNull();
    expect(session.canWrite()).toBe(false);
  });

  it('401 vira null, sem lançar', async () => {
    get.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Entre.'));

    await expect(session.load()).resolves.toBeNull();
    expect(session.me()).toBeNull();
  });

  it('outros erros sobem', async () => {
    get.mockRejectedValue(new ApiError(500, 'internal', 'Falhou.'));

    await expect(session.load()).rejects.toMatchObject({ status: 500 });
  });

  it.each([
    ['admin', true, false],
    ['demo_admin', false, true],
    ['user', false, false],
  ] as const)('papel %s: canWrite=%s, isDemo=%s', async (role, canWrite, isDemo) => {
    get.mockResolvedValue(me(role));
    await session.load();

    expect(session.canWrite()).toBe(canWrite);
    expect(session.isDemo()).toBe(isDemo);
  });

  it('sem sessão: canWrite e isDemo falsos', () => {
    expect(session.canWrite()).toBe(false);
    expect(session.isDemo()).toBe(false);
  });
});
