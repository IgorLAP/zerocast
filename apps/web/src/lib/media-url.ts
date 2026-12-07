/** Junta a URL base de mídia e um caminho relativo, sem barra dupla. */
export function mediaUrl(
  path: string,
  base: string | undefined = process.env.NEXT_PUBLIC_MEDIA_BASE_URL,
): string {
  if (!base) {
    throw new Error('NEXT_PUBLIC_MEDIA_BASE_URL não configurada');
  }
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
