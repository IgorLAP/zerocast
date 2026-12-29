import {
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AdminRunList, AdminRunView } from '@zerocast/contracts';
import { ApiClient, errorMessage } from '../core/api';
import { AuthFailureHandler } from '../core/auth-failure';
import { livePoll } from '../core/live-poll';
import { formatDateTime } from '../shared/format';
import { clipTitle, doneCount, EMPTY, isActiveRun, runLabel } from './run-format';

/** Fila: runs de todas as contas nas últimas 24 h, ao vivo enquanto houver run ativo (§5.4). */
@Component({
  selector: 'app-queue-page',
  imports: [RouterLink],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './queue-page.html',
  styleUrl: './queue.css',
})
export class QueuePage implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly authFailure = inject(AuthFailureHandler);
  private readonly destroyRef = inject(DestroyRef);
  private poll: { stop(): void } | undefined;

  protected readonly runs = signal<AdminRunView[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly clipTitle = clipTitle;
  protected readonly doneCount = doneCount;
  protected readonly runLabel = runLabel;
  protected readonly isActiveRun = isActiveRun;
  protected readonly formatDateTime = formatDateTime;
  protected readonly empty = EMPTY;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.poll?.stop());
    this.start();
  }

  /** "Tentar novamente": recomeça o ciclo, com busca na hora. */
  protected retry(): void {
    if (this.runs() === null) this.loading.set(true);
    this.start();
  }

  private start(): void {
    this.poll?.stop();
    this.poll = livePoll(() => this.fetchOnce());
  }

  /** Erro com a lista na tela: ela fica, com o aviso acima; o ciclo tenta de novo em 30 s. */
  private async fetchOnce(): Promise<boolean> {
    try {
      const { runs } = await this.api.get<AdminRunList>('/admin/runs');
      this.runs.set(runs);
      this.loadError.set(null);
      return runs.some(isActiveRun);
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
}
