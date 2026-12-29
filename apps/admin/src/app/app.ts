import { Component, CUSTOM_ELEMENTS_SCHEMA, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
  RouterOutlet,
} from '@angular/router';
import { filter, map, take } from 'rxjs';

/** Raiz: carregamento até a primeira navegação (o guard espera o `GET /me`) e o `<zc-toaster>`. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    @if (loading()) {
      <p class="zc-loading admin-loading" role="status" aria-busy="true">
        <span class="zc-spinner" aria-hidden="true"></span>
        <span class="zc-visually-hidden">Carregando…</span>
      </p>
    }
    <router-outlet />
    <zc-toaster></zc-toaster>
  `,
  styles: `
    .admin-loading {
      padding: var(--zc-space-4);
    }
  `,
})
export class App {
  protected readonly loading = toSignal(
    inject(Router).events.pipe(
      filter(
        (event) =>
          event instanceof NavigationEnd ||
          event instanceof NavigationCancel ||
          event instanceof NavigationError ||
          event instanceof NavigationSkipped,
      ),
      take(1),
      map(() => false),
    ),
    { initialValue: true },
  );
}
