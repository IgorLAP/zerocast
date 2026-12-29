import { TestBed } from '@angular/core/testing';
import { screen } from '@testing-library/dom';
import { Activate } from './activate';

describe('Activate', () => {
  afterEach(() => document.body.replaceChildren());

  it('explica a falta de acesso e leva à /conta do site', async () => {
    const fixture = TestBed.createComponent(Activate);
    await fixture.whenStable();
    document.body.append(fixture.nativeElement as HTMLElement);

    expect(screen.getByText('Sua conta ainda não tem acesso ao painel.')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Ativar o modo demonstração' });
    expect(link.getAttribute('href')).toBe('https://zerocast.dev/conta');
  });
});
