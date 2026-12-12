export const NETWORK_ERROR_MESSAGE = 'Não foi possível falar com o servidor. Tente novamente.';

/** Mensagem pt-BR pronta para exibir a partir de qualquer erro lançado por `apiFetch`. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const { message } = error as { message: unknown };
    if (typeof message === 'string' && message) return message;
  }
  return NETWORK_ERROR_MESSAGE;
}

export function isUnauthenticated(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 401
  );
}

export function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}
