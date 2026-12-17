import { escapeHtml } from './escape-html.js';

/**
 * Aviso ao dono do endereço quando alguém tenta cadastrar um e-mail que já tem conta. A resposta
 * do cadastro é igual nos dois casos (para não revelar quem tem conta); só quem lê este e-mail
 * fica sabendo, e fica sabendo também que a senha digitada na tentativa não foi salva.
 */
export function accountExistsEmail(
  loginUrl: string,
  forgotPasswordUrl: string,
): {
  subject: string;
  html: string;
  text: string;
} {
  const url = escapeHtml(loginUrl);
  const forgotUrl = escapeHtml(forgotPasswordUrl);
  return {
    subject: 'Tentativa de cadastro no zerocast',
    html: [
      '<p>Olá!</p>',
      '<p>Alguém tentou criar uma conta no zerocast com este e-mail, mas ele já tem uma conta.</p>',
      '<p><strong>Se foi você:</strong> entre com a senha do primeiro cadastro. A senha digitada agora não foi salva. Se ainda não confirmou o e-mail, entre e peça um novo link em Minha conta.</p>',
      `<p><a href="${url}">Entrar no zerocast</a></p>`,
      `<p>Esqueceu a senha? <a href="${forgotUrl}">Redefina aqui</a></p>`,
      '<p><strong>Se não foi você:</strong> ignore esta mensagem; nada mudou na sua conta.</p>',
    ].join('\n'),
    text: [
      'Olá!',
      '',
      'Alguém tentou criar uma conta no zerocast com este e-mail, mas ele já tem uma conta.',
      '',
      'Se foi você: entre com a senha do primeiro cadastro. A senha digitada agora não foi salva.',
      'Se ainda não confirmou o e-mail, entre e peça um novo link em Minha conta.',
      loginUrl,
      '',
      'Esqueceu a senha? Redefina aqui:',
      forgotPasswordUrl,
      '',
      'Se não foi você: ignore esta mensagem; nada mudou na sua conta.',
    ].join('\n'),
  };
}
