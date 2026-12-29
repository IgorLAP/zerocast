import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { screen } from '@testing-library/dom';
import { App } from './app';
import { SessionService } from './core/session';

@Component({ template: '<h1>Painel</h1>' })
class Page {}

describe('App', () => {
  let release: (allowed: boolean) => void;

  beforeEach(() => {
    // O guard espera o `GET /me`; aqui, até o teste liberar.
    const decision = new Promise<boolean>((resolve) => (release = resolve));
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '', component: Page, canActivate: [() => decision] }])],
    });
  });

  it('mostra o carregamento até a primeira navegação terminar e tem o <zc-toaster> na raiz', async () => {
    const fixture = TestBed.createComponent(App);
    const element = fixture.nativeElement as HTMLElement;
    const navigation = TestBed.inject(Router).navigateByUrl('/');
    fixture.detectChanges();

    const loading = element.querySelector('.zc-loading[role="status"]');
    expect(loading?.querySelector('.zc-spinner')).toBeTruthy();
    expect(loading?.textContent).toContain('Carregando');
    expect(element.querySelector('zc-toaster')).toBeTruthy();

    release(true);
    await navigation;
    await fixture.whenStable();

    expect(element.querySelector('.zc-loading')).toBeNull();
    expect(element.querySelector('h1')?.textContent).toBe('Painel');
  });

  it('navegação negada (ex.: saindo para o login) também tira o carregamento', async () => {
    const fixture = TestBed.createComponent(App);
    const navigation = TestBed.inject(Router).navigateByUrl('/');
    release(false);
    await navigation;
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('.zc-loading')).toBeNull();
  });
});

describe('App: falha no primeiro /me', () => {
  afterEach(() => document.body.replaceChildren());

  it('mostra a mensagem com "Tentar novamente", que refaz a navegação', async () => {
    let attempts = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'consumo',
            component: Page,
            canActivate: [
              () => {
                attempts += 1;
                if (attempts === 1) {
                  TestBed.inject(SessionService).loadFailure.set({
                    message: 'Sem servidor.',
                    url: '/consumo',
                  });
                  return false;
                }
                return true;
              },
            ],
          },
        ]),
      ],
    });
    const fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement as HTMLElement);
    await TestBed.inject(Router).navigateByUrl('/consumo');
    await fixture.whenStable();

    expect(screen.getByRole('alert').textContent).toContain('Sem servidor.');
    expect(document.querySelector('.zc-loading')).toBeNull();

    screen.getByRole('button', { name: 'Tentar novamente' }).click();
    await fixture.whenStable();

    expect(attempts).toBe(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    expect(document.querySelector('h1')?.textContent).toBe('Painel');
    expect(TestBed.inject(Router).url).toBe('/consumo');
  });
});
