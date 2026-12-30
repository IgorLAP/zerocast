/** Sai do admin para outra origem (ex.: login do site). Separado para os testes substituírem. */
export function leaveTo(url: string): void {
  window.location.assign(url);
}
