import { Component, inject, input, output } from '@angular/core';
import { SessionService } from '../core/session';

let nextId = 0;

export const WRITE_HINT =
  'Ação disponível apenas para o administrador. Este é um modo demonstração.';

/**
 * Botão de escrita (liberar trava, salvar filme). Quem não é `admin` vê o botão desabilitado,
 * ligado por `aria-describedby` à dica visível. Só habilita ou desabilita: quem autoriza é a API.
 *
 * `<app-write-button (press)="salvar()">Salvar</app-write-button>`; `type="submit"` num formulário.
 */
@Component({
  selector: 'app-write-button',
  template: `
    <button
      class="zc-button"
      [type]="type()"
      [disabled]="!session.canWrite()"
      [attr.aria-describedby]="session.canWrite() ? null : hintId"
      (click)="onClick()"
    >
      <ng-content />
    </button>
    @if (!session.canWrite()) {
      <p class="zc-muted admin-write-hint" [id]="hintId">{{ hint }}</p>
    }
  `,
  styles: `
    .admin-write-hint {
      margin: var(--zc-space-2) 0 0;
    }
  `,
})
export class WriteButton {
  protected readonly session = inject(SessionService);
  protected readonly hint = WRITE_HINT;
  protected readonly hintId = `admin-write-hint-${++nextId}`;

  readonly type = input<'button' | 'submit'>('button');
  readonly press = output<void>();

  /** A garantia fica no código, não só no `disabled`: sem permissão de escrita, nada é emitido. */
  protected onClick(): void {
    if (this.session.canWrite()) this.press.emit();
  }
}
