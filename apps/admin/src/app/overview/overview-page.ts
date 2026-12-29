import {
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  type ElementRef,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AdminOverview } from '@zerocast/contracts';
// Só o tipo: o módulo dos Web Components é carregado por `import()` no main.ts.
import type { ZcConfirm } from '@zerocast/design-system/elements';
import { ApiClient, errorMessage } from '../core/api';
import { AuthFailureHandler } from '../core/auth-failure';
import { livePoll } from '../core/live-poll';
import { toastError } from '../core/toast';
import {
  formatDateTime,
  formatNumber,
  formatPercent,
  LOCK_PERCENT,
  METRIC_LABELS,
} from '../shared/format';
import { WriteButton } from '../shared/write-button';

/** Visão geral: consumo do mês, trava de custo (com liberar) e a fila agora. */
@Component({
  selector: 'app-overview-page',
  imports: [RouterLink, WriteButton],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './overview-page.html',
  styleUrl: './overview-page.css',
})
export class OverviewPage implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly authFailure = inject(AuthFailureHandler);
  private readonly destroyRef = inject(DestroyRef);
  private poll: { stop(): void } | undefined;
  private readonly confirm = viewChild<ElementRef<ZcConfirm>>('confirm');

  protected readonly overview = signal<AdminOverview | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly labels = METRIC_LABELS;
  protected readonly lockPercent = LOCK_PERCENT;
  protected readonly formatNumber = formatNumber;
  protected readonly formatPercent = formatPercent;

  /** `takenAt` mais recente entre as métricas. */
  protected readonly lastTakenAt = computed(() => {
    const usage = this.overview()?.usage ?? [];
    if (usage.length === 0) return null;
    const latest = Math.max(...usage.map((item) => Date.parse(item.takenAt)));
    return formatDateTime(new Date(latest).toISOString());
  });

  protected readonly lockText = computed(() => {
    const lock = this.overview()?.lock;
    if (!lock?.locked) return 'Desligada';
    const since = lock.lockedAt ? ` desde ${formatDateTime(lock.lockedAt)}` : '';
    const reason = lock.reason ? `: ${lock.reason}` : '';
    return `Ligada${since}${reason}`;
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.poll?.stop());
    this.start();
  }

  /** "Tentar novamente": recomeça o ciclo, com busca na hora (spinner só sem dados). */
  protected load(): void {
    if (this.overview() === null) this.loading.set(true);
    this.start();
  }

  /** O bloco "Fila agora" fica ao vivo: o ciclo do `livePoll` (§5.4) busca o overview inteiro. */
  private start(): void {
    this.poll?.stop();
    this.poll = livePoll(() => this.fetchOnce());
  }

  /** Erro com dados na tela: eles ficam, com o aviso acima; o ciclo tenta de novo em 30 s. */
  private async fetchOnce(): Promise<boolean> {
    try {
      const overview = await this.api.get<AdminOverview>('/admin/overview');
      this.overview.set(overview);
      this.loadError.set(null);
      return overview.runs.active > 0;
    } catch (error) {
      // Sessão perdida (401) ou sem acesso ao painel (403): sai do ciclo e da tela.
      if (this.authFailure.handle(error)) {
        this.poll?.stop();
        return false;
      }
      this.loadError.set(errorMessage(error));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  protected async release(): Promise<void> {
    const element = this.confirm()?.nativeElement;
    if (!element) return;
    // O módulo dos Web Components chega por `import()`: sem isso, um clique logo depois do
    // carregamento acharia `open` indefinido.
    await customElements.whenDefined('zc-confirm');
    if (!(await element.open())) return;
    try {
      await this.api.post<void>('/admin/cost-lock/release');
      // Recarrega sem spinner: os dados atuais ficam na tela até a resposta.
      this.overview.set(await this.api.get<AdminOverview>('/admin/overview'));
    } catch (error) {
      void toastError(errorMessage(error));
    }
  }
}
