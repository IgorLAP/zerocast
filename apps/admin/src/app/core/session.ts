import { computed, inject, Injectable, signal } from '@angular/core';
import type { Me } from '@zerocast/contracts';
import { ApiClient, ApiError } from './api';

/** Falha do primeiro `GET /me` que não é 401 (rede, 5xx): a raiz mostra e oferece repetir. */
export interface LoadFailure {
  message: string;
  /** URL que o guard negou, para o "Tentar novamente" navegar de novo. */
  url: string;
}

/**
 * Sessão vinda de `GET /me`. O papel vem sempre da API: aqui ele só habilita ou desabilita
 * botões; quem autoriza de fato é a API em cada rota.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly api = inject(ApiClient);
  private readonly current = signal<Me | null>(null);

  readonly me = this.current.asReadonly();
  readonly canWrite = computed(() => this.current()?.role === 'admin');
  readonly isDemo = computed(() => this.current()?.role === 'demo_admin');
  readonly loadFailure = signal<LoadFailure | null>(null);

  /** Esquece a sessão em cache: o próximo guard busca `GET /me` de novo. */
  clear(): void {
    this.current.set(null);
  }

  /** `null` sem sessão (401); outros erros sobem. */
  async load(): Promise<Me | null> {
    try {
      const me = await this.api.get<Me>('/me');
      this.current.set(me);
      return me;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.current.set(null);
        return null;
      }
      throw error;
    }
  }
}
