import { escapeHtml } from './escape-html.js';

/** E-mail com o link de redefinição de senha (vale por 1 hora e só pode ser usado uma vez). */
export function passwordResetEmail(resetUrl: string): {
  subject: string;
  html: string;
  text: string;
} {
  const url = escapeHtml(resetUrl);
  return {
    subject: 'Redefinição de senha no zerocast',
    html: [
      '<p>Olá!</p>',
      '<p>Recebemos um pedido para redefinir a senha da sua conta no zerocast.</p>',
      `<p><a href="${url}">Definir nova senha</a></p>`,
      '<p>O link vale por 1 hora e só pode ser usado uma vez.</p>',
      '<p><strong>Se não foi você:</strong> ignore esta mensagem; sua senha não mudou.</p>',
    ].join('\n'),
    text: [
      'Olá!',
      '',
      'Recebemos um pedido para redefinir a senha da sua conta no zerocast.',
      '',
      'Defina uma nova senha pelo link:',
      resetUrl,
      '',
      'O link vale por 1 hora e só pode ser usado uma vez.',
      '',
      'Se não foi você: ignore esta mensagem; sua senha não mudou.',
    ].join('\n'),
  };
}
