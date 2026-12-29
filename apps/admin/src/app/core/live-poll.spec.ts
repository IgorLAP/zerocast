import { ACTIVE_INTERVAL_MS, IDLE_INTERVAL_MS, livePoll } from './live-poll';

/** Documento falso: só o que o `livePoll` usa (estado de visibilidade e o evento). */
class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';

  setVisibility(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

describe('livePoll', () => {
  let doc: FakeDocument;
  let poll: { stop(): void } | undefined;

  const start = (fetchOnce: () => Promise<boolean>) => {
    poll = livePoll(fetchOnce, { doc: doc as unknown as Document });
    return poll;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    doc = new FakeDocument();
  });

  afterEach(() => {
    poll?.stop();
    poll = undefined;
    vi.useRealTimers();
  });

  it('usa os intervalos combinados', () => {
    expect(ACTIVE_INTERVAL_MS).toBe(1500);
    expect(IDLE_INTERVAL_MS).toBe(30_000);
  });

  it('busca na hora e, com run ativo, a cada 1500 ms', async () => {
    const fetchOnce = vi.fn().mockResolvedValue(true);
    start(fetchOnce);
    expect(fetchOnce).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS - 1);
    expect(fetchOnce).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it('sem run ativo, busca a cada 30 s', async () => {
    const fetchOnce = vi.fn().mockResolvedValue(false);
    start(fetchOnce);
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS - 1);
    expect(fetchOnce).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
  });

  it('troca o intervalo conforme a última resposta', async () => {
    const fetchOnce = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    start(fetchOnce);

    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS - ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it('aba oculta não busca, nem com run ativo', async () => {
    const fetchOnce = vi.fn().mockResolvedValue(true);
    start(fetchOnce);
    await vi.advanceTimersByTimeAsync(0);

    doc.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS * 4);
    expect(fetchOnce).toHaveBeenCalledTimes(1);
  });

  it('aberta já oculta, não busca até ficar visível', async () => {
    doc.visibilityState = 'hidden';
    const fetchOnce = vi.fn().mockResolvedValue(true);
    start(fetchOnce);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(fetchOnce).not.toHaveBeenCalled();

    doc.setVisibility('visible');
    expect(fetchOnce).toHaveBeenCalledTimes(1);
  });

  it('busca terminando com a aba já oculta não agenda a próxima', async () => {
    let resolve!: (active: boolean) => void;
    const fetchOnce = vi.fn(() => new Promise<boolean>((r) => (resolve = r)));
    start(fetchOnce);

    doc.setVisibility('hidden');
    resolve(true);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS * 2);
    expect(fetchOnce).toHaveBeenCalledTimes(1);
  });

  it('ao ficar visível, busca na hora e volta a agendar', async () => {
    const fetchOnce = vi.fn().mockResolvedValue(true);
    start(fetchOnce);
    await vi.advanceTimersByTimeAsync(0);
    doc.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);

    doc.setVisibility('visible');
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it('ficar visível com uma busca em andamento não abre um segundo ciclo', async () => {
    let resolve!: (active: boolean) => void;
    const fetchOnce = vi.fn(() => new Promise<boolean>((r) => (resolve = r)));
    start(fetchOnce);

    doc.setVisibility('visible');
    expect(fetchOnce).toHaveBeenCalledTimes(1);

    resolve(true);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    resolve(true);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it('erro numa busca não para o ciclo: agenda a próxima em 30 s', async () => {
    const fetchOnce = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValue(true);
    start(fetchOnce);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS - ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(ACTIVE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(3);
  });

  it('stop() cancela o timer e o listener de visibilidade', async () => {
    const removeListener = vi.spyOn(doc, 'removeEventListener');
    const fetchOnce = vi.fn().mockResolvedValue(true);
    const handle = start(fetchOnce);
    await vi.advanceTimersByTimeAsync(0);

    handle.stop();
    expect(removeListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    doc.setVisibility('hidden');
    doc.setVisibility('visible');
    expect(fetchOnce).toHaveBeenCalledTimes(1);
  });

  it('stop() durante uma busca impede o agendamento seguinte', async () => {
    let resolve!: (active: boolean) => void;
    const fetchOnce = vi.fn(() => new Promise<boolean>((r) => (resolve = r)));
    const handle = start(fetchOnce);

    handle.stop();
    resolve(true);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(1);
  });

  it('sem `doc`, usa o document global', async () => {
    const fetchOnce = vi.fn().mockResolvedValue(false);
    poll = livePoll(fetchOnce);
    expect(fetchOnce).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(IDLE_INTERVAL_MS);
    expect(fetchOnce).toHaveBeenCalledTimes(2);
  });
});
