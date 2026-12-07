/** Remove BOM, converte CRLF/CR em LF e descarta linhas em branco iniciais. */
export function normalizeText(text: string): string {
  const noBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return noBom.replace(/\r\n?/g, '\n').replace(/^\n+/, '');
}

export function srtToVtt(srt: string): string {
  const body = normalizeText(srt).replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${body}`;
}

/** Normaliza um .vtt existente (BOM e quebras de linha) sem alterar o conteúdo. */
export function normalizeVtt(vtt: string): string {
  return normalizeText(vtt);
}
