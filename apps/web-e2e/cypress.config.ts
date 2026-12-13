import { defineConfig } from 'cypress';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OUTBOX = resolve(__dirname, 'tmp/outbox.jsonl');

interface OutboxLine {
  to: string;
  kind: 'confirmation' | 'account_exists';
  confirmUrl?: string;
}

/** Último e-mail de confirmação enviado a `to` (lido da caixa de saída do mailer `file`). */
function lastEmail(to: string): { confirmUrl: string } | null {
  if (!existsSync(OUTBOX)) return null;
  const lines = readFileSync(OUTBOX, 'utf8').split('\n').filter(Boolean);
  for (const line of lines.reverse()) {
    const mail = JSON.parse(line) as OutboxLine;
    if (mail.to === to && mail.kind === 'confirmation') return { confirmUrl: mail.confirmUrl! };
  }
  return null;
}

export default defineConfig({
  e2e: {
    baseUrl: 'http://localhost:3100',
    specPattern: 'src/e2e/**/*.cy.ts',
    supportFile: 'src/support/e2e.ts',
    video: false,
    screenshotOnRunFailure: true,
    setupNodeEvents(on) {
      on('task', { lastEmail });
    },
  },
});
