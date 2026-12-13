import { appendFile } from 'node:fs/promises';
import type { Mailer } from './mailer.js';

/**
 * E2E: acrescenta uma linha JSON por e-mail ao arquivo, com `kind` para separar os tipos:
 * `{ to, kind: 'confirmation', confirmUrl, sentAt }` ou `{ to, kind: 'account_exists', loginUrl, sentAt }`.
 */
export class FileMailer implements Mailer {
  constructor(private readonly file: string) {}

  sendConfirmation(to: string, confirmUrl: string): Promise<void> {
    return this.append({ to, kind: 'confirmation', confirmUrl });
  }

  sendAccountExists(to: string, loginUrl: string): Promise<void> {
    return this.append({ to, kind: 'account_exists', loginUrl });
  }

  private async append(mail: Record<string, string>): Promise<void> {
    const line = JSON.stringify({ ...mail, sentAt: new Date().toISOString() });
    await appendFile(this.file, `${line}\n`, 'utf8');
  }
}
