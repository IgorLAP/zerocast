import {
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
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
    void this.load();
  }

  /** Primeira carga e "Tentar novamente": spinner e, na falha, a mensagem na tela. */
  protected async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      this.overview.set(await this.api.get<AdminOverview>('/admin/overview'));
    } catch (error) {
      this.loadError.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected async release(): Promise<void> {
    const confirmed = await this.confirm()?.nativeElement.open();
    if (!confirmed) return;
    try {
      await this.api.post<void>('/admin/cost-lock/release');
      // Recarrega sem spinner: os dados atuais ficam na tela até a resposta.
      this.overview.set(await this.api.get<AdminOverview>('/admin/overview'));
    } catch (error) {
      void toastError(errorMessage(error));
    }
  }
}
