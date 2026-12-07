const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]+)?$/;

/** Interpreta `--subs <lang>=<arquivo>`; lança erro em pt-BR se inválido. */
export function parseSubsArg(value: string): { lang: string; path: string } {
  const eq = value.indexOf('=');
  if (eq < 1 || eq === value.length - 1) {
    throw new Error(`--subs inválido: '${value}' (use <lang>=<arquivo.srt|.vtt>)`);
  }
  const lang = value.slice(0, eq);
  const path = value.slice(eq + 1);
  if (!LANG_RE.test(lang)) {
    throw new Error(`--subs com idioma inválido: '${lang}' (ex.: pt, en, pt-BR)`);
  }
  return { lang, path };
}
