export const MAILER = Symbol('MAILER');

export interface Mailer {
  sendConfirmation(to: string, confirmUrl: string): Promise<void>;
}
