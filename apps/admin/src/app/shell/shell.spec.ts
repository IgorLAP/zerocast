import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { screen, within } from '@testing-library/dom';
import type { Me } from '@zerocast/contracts';
import { SessionService } from '../core/session';
import { Shell } from './shell';

const BANNER = 'Modo demonstração: você vê tudo, mas não pode alterar nada.';

@Component({ template: '<h1>Página</h1>' })
class Blank {}

function sessionWith(role: Me['role']) {
  const me = signal<Me | null>({ id: 'u1', email: 'ana@example.com', role, emailConfirmed: true });
  return {
    me,
    isDemo: signal(role === 'demo_admin'),
    canWrite: signal(role === 'admin'),
  };
}

async function render(role: Me['role'], url = '/') {
  TestBed.configureTestingModule({
    providers: [
      { provide: SessionService, useValue: sessionWith(role) },
      provideRouter([
        {
          path: '',
          component: Shell,
          children: [
            { path: '', component: Blank },
            { path: 'fila', component: Blank },
            { path: 'fila/:id', component: Blank },
            { path: 'consumo', component: Blank },
            { path: 'catalogo', component: Blank },
          ],
        },
      ]),
    ],
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  document.body.replaceChildren(harness.routeNativeElement as HTMLElement);
  return harness;
}

describe('Shell', () => {
  afterEach(() => document.body.replaceChildren());

  it('topo com a marca, o e-mail da sessão e o link de volta ao site', async () => {
    await render('admin');

    expect(screen.getByText('zerocast admin')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
    const back = screen.getByRole('link', { name: 'Voltar ao site' });
    expect(back.getAttribute('href')).toBe('https://zerocast.dev');
  });

  it('faixa do modo demonstração só para demo_admin, com a copy exata', async () => {
    await render('demo_admin');

    expect(screen.getByText(BANNER)).toBeTruthy();
  });

  it('faixa dentro de um landmark (axe: region)', async () => {
    await render('demo_admin');
    const aside = screen.getByRole('complementary', { name: 'Modo demonstração' });

    expect(within(aside).getByRole('note').textContent?.trim()).toBe(BANNER);
  });

  it.each(['admin', 'user'] as const)('sem faixa para %s', async (role) => {
    await render(role);

    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('abas em <nav aria-label="Seções"> com aria-current na ativa', async () => {
    await render('admin');
    const nav = screen.getByRole('navigation', { name: 'Seções' });
    const tabs = within(nav).getAllByRole('link');

    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Visão geral',
      'Fila',
      'Consumo',
      'Catálogo',
    ]);
    expect(
      within(nav).getByRole('link', { name: 'Visão geral' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Fila' }).hasAttribute('aria-current')).toBe(
      false,
    );
  });

  it('o raio-x de um run (fila/:id) mantém a aba Fila marcada', async () => {
    const harness = await render('admin');
    await harness.navigateByUrl('/fila/r1');
    const nav = screen.getByRole('navigation', { name: 'Seções' });

    expect(within(nav).getByRole('link', { name: 'Fila' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      within(nav).getByRole('link', { name: 'Visão geral' }).hasAttribute('aria-current'),
    ).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/fila/r1');
  });
});
