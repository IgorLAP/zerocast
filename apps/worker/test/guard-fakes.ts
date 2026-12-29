import type { WorkerControl } from '../src/guard/worker-control.js';

/** Controle do worker em memória: conta os bloqueios e registra as montagens disparadas. */
export class FakeWorkerControl implements WorkerControl {
  blocked = 0;
  readonly assembled: string[] = [];
  assembleAttempts = 0;
  failBlock?: Error;
  failAssemble?: Error;
  /** Roda dentro do `block()`, antes de contar: para observar o estado do banco nesse instante. */
  onBlock?: () => Promise<void>;

  async block(): Promise<void> {
    await this.onBlock?.();
    if (this.failBlock) throw this.failBlock;
    this.blocked++;
  }

  async assemble(runId: string): Promise<void> {
    this.assembleAttempts++;
    if (this.failAssemble) throw this.failAssemble;
    this.assembled.push(runId);
  }
}
