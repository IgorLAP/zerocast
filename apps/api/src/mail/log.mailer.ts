import { Logger } from '@nestjs/common';
import type { Mailer } from './mailer.js';

/** Desenvolvimento: escreve o link no console. */
export class LogMailer implements Mailer {
  private readonly logger = new Logger('LogMailer');

  sendConfirmation(to: string, confirmUrl: string): Promise<void> {
    this.logger.log(`E-mail de confirmação para ${to}: ${confirmUrl}`);
    return Promise.resolve();
  }

  sendAccountExists(to: string, loginUrl: string): Promise<void> {
    this.logger.log(`Aviso de cadastro repetido para ${to}: ${loginUrl}`);
    return Promise.resolve();
  }
}
