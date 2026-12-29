import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { Me } from '@zerocast/contracts';
import { appConfig } from './app.config';
import { ApiClient } from './core/api';

const me = (role: Me['role']): Me => ({
  id: 'u1',
  email: 'ana@example.com',
  role,
  emailConfirmed: true,
});

async function start(role: Me['role']) {
  TestBed.configureTestingModule({
    providers: [
      ...appConfig.providers,
      {
        provide: ApiClient,
        // Só a sessão responde; as telas ficam carregando (o conteúdo é testado em cada uma).
        useValue: {
          get: vi.fn((path: string) =>
            path === '/me' ? Promise.resolve(me(role)) : new Promise(() => undefined),
          ),
        },
      },
    ],
  });
  return RouterTestingHarness.create();
}

describe('rotas do admin', () => {
  it.each([
    ['/', 'Visão geral'],
    ['/fila', 'Fila'],
    ['/fila/r1', 'Fila'],
    ['/consumo', 'Consumo'],
    ['/catalogo', 'Catálogo'],
  ])('%s abre a aba "%s" dentro da casca', async (url, section) => {
    const harness = await start('demo_admin');
    await harness.navigateByUrl(url);
    const page = harness.routeNativeElement as HTMLElement;

    expect(page.querySelector('nav[aria-label="Seções"]')).toBeTruthy();
    expect(page.querySelector('h1')?.textContent).toBe(section);
    expect(TestBed.inject(Title).getTitle()).toBe(`${section} · zerocast admin`);
  });

  it('papel user cai em /ativar, fora da casca', async () => {
    const harness = await start('user');
    await harness.navigateByUrl('/consumo');
    const page = harness.routeNativeElement as HTMLElement;

    expect(TestBed.inject(Router).url).toBe('/ativar');
    expect(page.querySelector('h1')?.textContent).toBe('Sua conta ainda não tem acesso ao painel.');
    expect(page.querySelector('nav')).toBeNull();
  });

  it('caminho desconhecido volta para a Visão geral', async () => {
    const harness = await start('admin');
    await harness.navigateByUrl('/nada');

    expect(TestBed.inject(Router).url).toBe('/');
  });
});
