export function srtToVtt(srt: string): string {
  const noBom = srt.charCodeAt(0) === 0xfeff ? srt.slice(1) : srt;
  const body = noBom
    .replace(/\r\n?/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
    .replace(/^\n+/, '');
  return `WEBVTT\n\n${body}`;
}
