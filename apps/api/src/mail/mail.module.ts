import { Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { FileMailer } from './file.mailer.js';
import { LogMailer } from './log.mailer.js';
import { MAILER, type Mailer } from './mailer.js';
import { ResendMailer } from './resend.mailer.js';

export function createMailer(env: Env): Mailer {
  switch (env.mailer) {
    case 'resend':
      if (!env.resendApiKey) throw new Error('RESEND_API_KEY ausente');
      return new ResendMailer(env.resendApiKey, env.mailFrom);
    case 'file':
      if (!env.mailOutboxFile) throw new Error('MAIL_OUTBOX_FILE ausente');
      return new FileMailer(env.mailOutboxFile);
    case 'log':
      return new LogMailer();
  }
}

@Module({
  providers: [{ provide: MAILER, inject: [ENV], useFactory: createMailer }],
  exports: [MAILER],
})
export class MailModule {}
