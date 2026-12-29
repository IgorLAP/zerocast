/**
 * Primeira letra do usuário + sempre 5 asteriscos + domínio inteiro (`r*****@gmail.com`):
 * o tamanho real do usuário não vaza. Sem `@`, não há domínio a mostrar: sai só `*****`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 0) return '*****';
  return `${email.slice(0, Math.min(at, 1))}*****${email.slice(at)}`;
}
