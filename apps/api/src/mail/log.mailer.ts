import { Logger } from '@nestjs/common';
import type { Mailer } from './mailer.js';

/** Desenvolvimento: escreve o link no console. */
export class LogMailer implements Mailer {
  private readonly logger = new Logger('LogMailer');

  sendConfirmation(to: string, confirmUrl: string): Promise<void> {
    this.logger.log(`E-mail de confirmação para ${to}: ${confirmUrl}`);
    return Promise.resolve();
  }

  sendAccountExists(to: string, loginUrl: string, forgotPasswordUrl: string): Promise<void> {
    this.logger.log(
      `Aviso de cadastro repetido para ${to}: ${loginUrl} (esqueci a senha: ${forgotPasswordUrl})`,
    );
    return Promise.resolve();
  }

  sendPasswordReset(to: string, resetUrl: string): Promise<void> {
    this.logger.log(`E-mail de redefinição de senha para ${to}: ${resetUrl}`);
    return Promise.resolve();
  }
}
