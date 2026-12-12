// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Aceita apenas caminhos internos ("/x"); qualquer outra coisa vira "/". */
export function safeNext(next: string | null | undefined): string {
  if (
    !next ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.startsWith('/\\') ||
    CONTROL_CHARS.test(next)
  ) {
    return '/';
  }
  return next;
}
