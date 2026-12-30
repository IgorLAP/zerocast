import { Component } from '@angular/core';
import { environment } from '../../environments/environment';

/** Conta `user`: o painel exige o modo demonstração, ativado na /conta do site. */
@Component({
  selector: 'app-activate',
  template: `
    <main class="zc-narrow">
      <h1>Sua conta ainda não tem acesso ao painel.</h1>
      <p><a [href]="accountUrl">Ativar o modo demonstração</a></p>
    </main>
  `,
  // Fora do shell: sem o padding do .admin-main, o texto colaria na borda.
  styles: `
    main {
      padding: var(--zc-space-4);
    }
  `,
})
export class Activate {
  protected readonly accountUrl = `${environment.webUrl}/conta`;
}
