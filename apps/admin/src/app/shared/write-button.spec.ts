import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { screen } from '@testing-library/dom';
import { SessionService } from '../core/session';
import { WRITE_HINT, WriteButton } from './write-button';

@Component({
  imports: [WriteButton],
  template: `<app-write-button (press)="presses = presses + 1">Salvar</app-write-button>`,
})
class Host {
  presses = 0;
}

describe('WriteButton', () => {
  function render(canWrite: boolean) {
    TestBed.configureTestingModule({
      providers: [{ provide: SessionService, useValue: { canWrite: signal(canWrite) } }],
    });
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => document.body.replaceChildren());

  it('admin: botão habilitado, sem dica, e o clique emite', () => {
    const fixture = render(true);
    const button = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;

    expect(button.disabled).toBe(false);
    expect(button.hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByText(WRITE_HINT)).toBeNull();

    button.click();
    expect(fixture.componentInstance.presses).toBe(1);
  });

  it('sem permissão: desabilitado, ligado à dica, e um clique forçado não emite nada', () => {
    const fixture = render(false);
    const button = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    const hintId = button.getAttribute('aria-describedby') as string;
    expect(document.getElementById(hintId)?.textContent?.trim()).toBe(WRITE_HINT);

    // O `disabled` some (DevTools, por exemplo) e o evento chega mesmo assim.
    button.disabled = false;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(fixture.componentInstance.presses).toBe(0);
  });
});
