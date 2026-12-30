import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';

const TIMEOUT_MS = 2000;

/**
 * Avisa o site para expirar o cache do catálogo depois de gravar um filme (ADR 0020). Nunca
 * lança: se o aviso falhar, a edição continua valendo e o site segue o ISR de 300 s.
 */
@Injectable()
export class SiteRevalidator {
  private readonly logger = new Logger(SiteRevalidator.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  async revalidateCatalog(): Promise<void> {
    const secret = this.env.revalidateSecret;
    if (!secret) return;
    const url = `${this.env.appBaseUrl.replace(/\/+$/, '')}/api/revalidate`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'x-revalidate-secret': secret },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status !== 204) {
        this.logger.warn(`Aviso de revalidação ao site respondeu ${response.status}.`);
      }
    } catch (error) {
      // Só o nome do erro: a mensagem pode trazer detalhes da requisição.
      const reason = error instanceof Error ? error.name : 'erro desconhecido';
      this.logger.warn(`Aviso de revalidação ao site falhou: ${reason}.`);
    }
  }
}
