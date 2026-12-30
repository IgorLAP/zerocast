import {
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { AdminRunView } from '@zerocast/contracts';
import { ApiClient, ApiError, errorMessage } from '../core/api';
import { AuthFailureHandler } from '../core/auth-failure';
import { livePoll } from '../core/live-poll';
import {
  clipTitle,
  EMPTY,
  EXPIRED_NOTICE,
  isActiveRun,
  RENDITION_LABELS,
  RUNNING_TEXT,
  runLabel,
  seconds,
  size,
  timeline,
  totalMs,
} from './run-format';

export const NOT_FOUND_MESSAGE = 'Conversão não encontrada.';

/**
 * Raio-x de um run de qualquer conta: os mesmos dados do raio-x do Next (sem o player e o
 * crédito do clipe), ao vivo enquanto o run estiver ativo.
 */
@Component({
  selector: 'app-run-xray-page',
  imports: [RouterLink],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './run-xray-page.html',
  styleUrl: './queue.css',
})
export class RunXrayPage implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly authFailure = inject(AuthFailureHandler);
  private readonly destroyRef = inject(DestroyRef);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
  private poll: { stop(): void } | undefined;

  protected readonly run = signal<AdminRunView | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly notFound = signal(false);

  protected readonly title = computed(() => {
    const run = this.run();
    return run ? clipTitle(run.clipSlug) : '';
  });
  protected readonly label = computed(() => {
    const run = this.run();
    return run ? runLabel(run) : '';
  });
  protected readonly steps = computed(() => {
    const run = this.run();
    return run ? timeline(run).map((step) => `${step.label}: ${seconds(step.ms)}`) : [];
  });
  protected readonly total = computed(() => {
    const run = this.run();
    const ms = run ? totalMs(run) : null;
    return ms === null ? null : seconds(ms);
  });
  protected readonly active = computed(() => {
    const run = this.run();
    return run !== null && isActiveRun(run);
  });

  protected readonly renditionLabels = RENDITION_LABELS;
  protected readonly runningText = RUNNING_TEXT;
  protected readonly expiredNotice = EXPIRED_NOTICE;
  protected readonly notFoundMessage = NOT_FOUND_MESSAGE;
  protected readonly empty = EMPTY;
  protected readonly seconds = seconds;
  protected readonly size = size;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.poll?.stop());
    this.start();
  }

  /** "Tentar novamente": recomeça o ciclo, com busca na hora. */
  protected retry(): void {
    if (this.run() === null) this.loading.set(true);
    this.start();
  }

  private start(): void {
    this.poll?.stop();
    this.poll = livePoll(() => this.fetchOnce());
  }

  /** Run terminado ou inexistente encerra o ciclo: não há mais o que acompanhar. */
  private async fetchOnce(): Promise<boolean> {
    try {
      const run = await this.api.get<AdminRunView>(`/admin/runs/${encodeURIComponent(this.id)}`);
      this.run.set(run);
      this.loadError.set(null);
      const active = isActiveRun(run);
      if (!active) this.poll?.stop();
      return active;
    } catch (error) {
      // Sessão perdida (401) ou sem acesso ao painel (403): sai do ciclo e da tela.
      if (this.authFailure.handle(error)) {
        this.poll?.stop();
        return false;
      }
      if (error instanceof ApiError && error.status === 404) {
        this.notFound.set(true);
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
