const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export function confirmationEmail(confirmUrl: string): {
  subject: string;
  html: string;
  text: string;
} {
  const url = escapeHtml(confirmUrl);
  return {
    subject: 'Confirme seu e-mail no zerocast',
    html: [
      '<p>Olá!</p>',
      '<p>Para confirmar seu e-mail no zerocast, clique no link abaixo:</p>',
      `<p><a href="${url}">Confirmar meu e-mail</a></p>`,
      '<p>O link vale por 24 horas e só pode ser usado uma vez.</p>',
      '<p>Se você não criou uma conta no zerocast, ignore esta mensagem.</p>',
    ].join('\n'),
    text: [
      'Olá!',
      '',
      'Para confirmar seu e-mail no zerocast, abra o link abaixo:',
      confirmUrl,
      '',
      'O link vale por 24 horas e só pode ser usado uma vez.',
      'Se você não criou uma conta no zerocast, ignore esta mensagem.',
    ].join('\n'),
  };
}
