import { confirmationEmail } from './confirmation-email.js';
import type { Mailer } from './mailer.js';

/** Teto do trecho do corpo de erro que vai para a mensagem (e daí para o log). */
const MAX_DETAIL = 300;

/**
 * Envia pela API HTTP do Resend (sem SDK). Resposta não-2xx ou mais de 4 s → lança.
 * O erro leva o motivo dado pelo Resend (ex.: domínio não verificado), para o log explicar a falha.
 */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async sendConfirmation(to: string, confirmUrl: string): Promise<void> {
    const { subject, html, text } = confirmationEmail(confirmUrl);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      const detail = await errorDetail(res);
      throw new Error(`Resend respondeu ${res.status}${detail ? `: ${detail}` : ''}`);
    }
  }
}

/** Erro do Resend vem como `{ name, message }`; fora disso, usa o corpo cru, cortado. */
async function errorDetail(res: Response): Promise<string> {
  const body = await res.text().catch(() => '');
  try {
    const { name, message } = JSON.parse(body) as { name?: unknown; message?: unknown };
    if (typeof message === 'string') {
      return (typeof name === 'string' ? `${name}: ${message}` : message).slice(0, MAX_DETAIL);
    }
  } catch {
    // Corpo não é JSON: cai no texto cru.
  }
  return body.trim().slice(0, MAX_DETAIL);
}
