import { Component, computed, CUSTOM_ELEMENTS_SCHEMA, inject, signal } from '@angular/core';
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
import { SessionService } from './core/session';

/**
 * Raiz: carregamento até a primeira navegação (o guard espera o `GET /me`), a falha desse
 * `GET /me` com "Tentar novamente" e o `<zc-toaster>`.
 */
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
    @if (session.loadFailure(); as failure) {
      <div class="admin-failure">
        <p role="alert">{{ failure.message }}</p>
        <button type="button" class="zc-button" (click)="retry(failure.url)">
          Tentar novamente
        </button>
      </div>
    }
    <router-outlet />
    <zc-toaster></zc-toaster>
  `,
  styles: `
    .admin-loading,
    .admin-failure {
      padding: var(--zc-space-4);
    }
  `,
})
export class App {
  private readonly router = inject(Router);
  protected readonly session = inject(SessionService);
  private readonly retrying = signal(false);
  private readonly firstNavigation = toSignal(
    this.router.events.pipe(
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
  protected readonly loading = computed(() => this.firstNavigation() || this.retrying());

  /** Refaz a navegação negada: o guard busca o `GET /me` de novo. */
  protected async retry(url: string): Promise<void> {
    this.session.loadFailure.set(null);
    this.retrying.set(true);
    try {
      await this.router.navigateByUrl(url);
    } finally {
      this.retrying.set(false);
    }
  }
}
