import { confirmationEmail } from './confirmation-email.js';
import type { Mailer } from './mailer.js';

/** Envia pela API HTTP do Resend (sem SDK). Resposta não-2xx ou mais de 4 s → lança. */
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
    if (!res.ok) throw new Error(`Resend respondeu ${res.status}`);
  }
}
