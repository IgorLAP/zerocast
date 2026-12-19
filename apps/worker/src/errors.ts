/** Teto do motivo gravado no banco e mostrado no "raio-x". */
const MAX_LENGTH = 500;

/** Mensagem de `err` em uma linha, cortada em `MAX_LENGTH` caracteres. */
export function describeError(err: unknown): string {
  const message = (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').trim();
  return message.length > MAX_LENGTH ? `${message.slice(0, MAX_LENGTH - 1)}…` : message;
}

/** Roda `fn` e, se falhar, relança com `label` na frente, para o motivo dizer em que etapa foi. */
export async function step<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw new Error(`${label}: ${describeError(err)}`, { cause: err });
  }
}
