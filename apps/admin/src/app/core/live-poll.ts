/** Intervalo entre buscas enquanto a última resposta tinha run ativo (o mesmo do raio-x do Next). */
export const ACTIVE_INTERVAL_MS = 1500;
/** Intervalo sem run ativo: só para pegar runs novos. */
export const IDLE_INTERVAL_MS = 30_000;

/**
 * Ciclo de busca ao vivo do admin (spec §5.4). Busca na hora e reagenda com
 * `ACTIVE_INTERVAL_MS` se `fetchOnce` respondeu `true` (há run ativo), senão com
 * `IDLE_INTERVAL_MS`; erro numa busca reagenda com `IDLE_INTERVAL_MS`. Com a aba oculta nada é
 * buscado nem agendado; ao voltar a ficar visível, busca na hora e retoma o ciclo.
 * `stop()` cancela o timer e o listener de `visibilitychange`.
 */
export function livePoll(
  fetchOnce: () => Promise<boolean /* há run ativo */>,
  opts: { doc?: Document } = {},
): { stop(): void } {
  const doc = opts.doc ?? document;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let stopped = false;

  const hidden = () => doc.visibilityState === 'hidden';

  const cancelTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const schedule = (ms: number) => {
    cancelTimer();
    if (stopped || hidden()) return;
    timer = setTimeout(() => void tick(), ms);
  };

  const tick = async () => {
    timer = undefined;
    // Uma busca por vez: quem a terminar agenda a próxima.
    if (stopped || inFlight || hidden()) return;
    inFlight = true;
    let active = false;
    try {
      active = await fetchOnce();
    } catch {
      active = false;
    } finally {
      inFlight = false;
    }
    schedule(active ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS);
  };

  const onVisibilityChange = () => {
    cancelTimer();
    if (!hidden()) void tick();
  };

  doc.addEventListener('visibilitychange', onVisibilityChange);
  void tick();

  return {
    stop() {
      stopped = true;
      cancelTimer();
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}
