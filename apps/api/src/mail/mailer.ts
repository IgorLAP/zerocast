export const MAILER = Symbol('MAILER');

export interface Mailer {
  sendConfirmation(to: string, confirmUrl: string): Promise<void>;
  /** Aviso de tentativa de cadastro com um e-mail que já tem conta. */
  sendAccountExists(to: string, loginUrl: string, forgotPasswordUrl: string): Promise<void>;
  /** Link para definir uma nova senha (vale por 1 hora). */
  sendPasswordReset(to: string, resetUrl: string): Promise<void>;
}
