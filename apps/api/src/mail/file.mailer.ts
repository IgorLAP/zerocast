import { appendFile } from 'node:fs/promises';
import type { Mailer } from './mailer.js';

/** E2E: acrescenta uma linha JSON `{ to, confirmUrl, sentAt }` ao arquivo. */
export class FileMailer implements Mailer {
  constructor(private readonly file: string) {}

  async sendConfirmation(to: string, confirmUrl: string): Promise<void> {
    const line = JSON.stringify({ to, confirmUrl, sentAt: new Date().toISOString() });
    await appendFile(this.file, `${line}\n`, 'utf8');
  }
}
