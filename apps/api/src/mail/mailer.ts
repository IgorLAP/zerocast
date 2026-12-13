export const MAILER = Symbol('MAILER');

export interface Mailer {
  sendConfirmation(to: string, confirmUrl: string): Promise<void>;
  /** Aviso de tentativa de cadastro com um e-mail que já tem conta. */
  sendAccountExists(to: string, loginUrl: string): Promise<void>;
}
