'use client';

import { demoClips } from '@zerocast/catalog';
import type { Me, PipelineRunView, PipelineStatusView } from '@zerocast/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ClipCredit } from '../../components/clip-credit';
import { apiFetch } from '../../lib/api/client';
import { createPipelineRun, fetchPipelineRuns, fetchPipelineStatus } from '../../lib/api/pipeline';
import { errorMessage, hasCode, isUnauthenticated } from '../../lib/error-message';
import { mediaUrl } from '../../lib/media-url';
import { hasSessionHint } from '../../lib/session-hint';
import { mergeRuns, RunHistory } from './run-history';
import { RunXray, runLabel } from './run-xray';
import { isActiveRun, usePipelineRun } from './use-pipeline-run';

const LOGIN_HREF = '/entrar?next=/pipeline';
const LOCK_NOTICE =
  'Demonstração pausada. Este é um projeto de portfólio que roda 100% dentro das cotas gratuitas de cloud. Para garantir custo zero, a conversão de vídeos é pausada automaticamente quando o uso mensal chega perto do limite. Os filmes do catálogo continuam disponíveis normalmente.';
const QUOTA_NOTICE = 'As conversões de hoje acabaram; volte amanhã.';
const ACCOUNT_NOTICE = 'Você já usou as 3 conversões de hoje; volte amanhã.';

type Load =
  | { kind: 'loading' }
  | { kind: 'visitor' }
  | { kind: 'error'; message: string }
  | { kind: 'member'; me: Me };

function withConverted(status: PipelineStatusView, clipSlug: string): PipelineStatusView {
  return status.convertedToday.includes(clipSlug)
    ? status
    : { ...status, convertedToday: [...status.convertedToday, clipSlug] };
}

/** Troca o run pela versão nova; um run que ainda não está na lista entra no topo. */
function upsertRun(runs: PipelineRunView[], run: PipelineRunView): PipelineRunView[] {
  return runs.some((r) => r.id === run.id)
    ? runs.map((r) => (r.id === run.id ? run : r))
    : [run, ...runs];
}

function runIdOf(error: unknown): string | null {
  const runId = (error as { runId?: unknown }).runId;
  return typeof runId === 'string' ? runId : null;
}

export function PipelineDemo() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [status, setStatus] = useState<PipelineStatusView>({
    locked: false,
    dailyRemaining: 0,
    accountRemaining: null,
    convertedToday: [],
  });
  /** Histórico da conta (últimas 24 h), do mais novo para o mais antigo. */
  const [runs, setRuns] = useState<PipelineRunView[]>([]);
  /** Run mostrado no raio-x. */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Run acompanhado por polling: o ativo da conta (no máximo um), escolhido ou não. */
  const [runId, setRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const tracked = usePipelineRun(runId);
  const { run } = tracked;
  // Run visto ainda ativo: ao chegar a um estado final, o status pode ter mudado (trava, cota).
  const activeRunId = useRef<string | null>(null);
  /** Número da última consulta do histórico. */
  const listSeq = useRef(0);

  useEffect(() => {
    if (!hasSessionHint()) {
      setLoad({ kind: 'visitor' });
      return;
    }
    Promise.all([apiFetch<Me>('/me'), fetchPipelineStatus(), fetchPipelineRuns()]).then(
      ([me, pipelineStatus, history]) => {
        setStatus(pipelineStatus);
        setRuns(history.runs);
        setSelectedId(history.runs[0]?.id ?? null);
        // Runs finais vêm prontos da lista; só o ativo precisa de polling.
        setRunId(history.runs.find(isActiveRun)?.id ?? null);
        setLoad({ kind: 'member', me });
      },
      (e: unknown) => {
        setLoad(
          isUnauthenticated(e) ? { kind: 'visitor' } : { kind: 'error', message: errorMessage(e) },
        );
      },
    );
  }, []);

  const member = load.kind === 'member';
  // A cota diária e os convertidos de hoje viram com o dia: ao voltar para a aba, consulta de novo.
  useEffect(() => {
    if (!member) return;
    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return;
      fetchPipelineStatus().then(setStatus, () => undefined);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [member]);

  useEffect(() => {
    if (!run) return;
    setRuns((list) => upsertRun(list, run));
    if (isActiveRun(run)) {
      activeRunId.current = run.id;
      return;
    }
    if (activeRunId.current !== run.id) return;
    activeRunId.current = null;
    // Marca já o clipe; a consulta abaixo, se der certo, traz o mesmo do servidor.
    if (run.status === 'ready') setStatus((s) => withConverted(s, run.clipSlug));
    // Um run que falhou pela trava precisa do aviso de demonstração pausada. Se a consulta
    // falhar, o status anterior continua valendo e um 423 no próximo POST corrige.
    fetchPipelineStatus().then(setStatus, () => undefined);
    // O histórico também: a versão do servidor substitui a montada localmente.
    // Só a consulta mais recente vale: uma resposta antiga, fora de ordem, não volta a lista.
    const seq = ++listSeq.current;
    fetchPipelineRuns().then(
      (history) => {
        if (seq === listSeq.current) setRuns((list) => mergeRuns(history.runs, list));
      },
      () => undefined,
    );
  }, [run]);

  async function convert(clipSlug: string) {
    setBusy(true);
    setConvertError(null);
    try {
      const created = await createPipelineRun(clipSlug);
      // Recém-criado, o run está ativo mesmo que a primeira consulta já o encontre pronto.
      activeRunId.current = created.runId;
      setRunId(created.runId);
      setSelectedId(created.runId);
      setStatus((s) => ({
        ...s,
        dailyRemaining: Math.max(0, s.dailyRemaining - 1),
        accountRemaining: s.accountRemaining === null ? null : Math.max(0, s.accountRemaining - 1),
      }));
    } catch (e) {
      const activeRunId = hasCode(e, 'run_in_progress') ? runIdOf(e) : null;
      if (activeRunId) {
        setRunId(activeRunId);
        setSelectedId(activeRunId);
        // Mesmo run já acompanhado (ex.: o polling parou num erro): consulta de novo.
        if (activeRunId === runId) tracked.restart();
      } else if (hasCode(e, 'cost_lock')) setStatus((s) => ({ ...s, locked: true }));
      else if (hasCode(e, 'daily_quota')) setStatus((s) => ({ ...s, dailyRemaining: 0 }));
      else if (hasCode(e, 'account_daily_quota')) setStatus((s) => ({ ...s, accountRemaining: 0 }));
      else if (hasCode(e, 'clip_already_converted')) setStatus((s) => withConverted(s, clipSlug));
      else setConvertError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setResending(true);
    setResendError(null);
    try {
      await apiFetch('/auth/resend-confirmation', { method: 'POST' });
      setResendMessage('Enviamos um novo link de confirmação.');
    } catch (e) {
      setResendError(errorMessage(e));
    } finally {
      setResending(false);
    }
  }

  const intro = (
    <>
      <p>
        Esta página é uma demonstração do funcionamento interno do zerocast: a fila, a conversão das
        4 qualidades em paralelo e a montagem do master HLS. Os clipes são trechos curtos de filmes
        abertos, de propósito: assim a conversão é segura e cabe nas cotas gratuitas.
      </p>
      <p>
        Escolha um clipe e veja o pipeline trabalhar: cada qualidade (de 360p a 1080p) é convertida
        numa função serverless e o raio-x mostra cada etapa ao vivo. No fim, o resultado toca aqui
        mesmo, em streaming adaptativo.
      </p>
    </>
  );

  if (load.kind === 'loading') {
    return (
      <p role="status" aria-busy="true">
        Carregando…
      </p>
    );
  }
  if (load.kind === 'error') {
    return (
      <p role="alert" className="zc-form-error">
        {load.message}
      </p>
    );
  }
  // Sessão que expira durante o acompanhamento cai na mesma tela do visitante.
  if (load.kind === 'visitor' || tracked.unauthenticated) {
    return (
      <div>
        {intro}
        <p>
          <Link href={LOGIN_HREF}>Entre na sua conta</Link> para converter um clipe.
        </p>
      </div>
    );
  }
  if (!load.me.emailConfirmed) {
    return (
      <div>
        {intro}
        <p>Confirme seu e-mail para converter um clipe.</p>
        {!resendMessage && (
          <button
            type="button"
            className="zc-button"
            onClick={resend}
            disabled={resending}
            aria-busy={resending}
          >
            Reenviar e-mail de confirmação
          </button>
        )}
        {resendMessage && <p role="status">{resendMessage}</p>}
        {resendError && (
          <p role="alert" className="zc-form-error">
            {resendError}
          </p>
        )}
      </div>
    );
  }

  // `accountRemaining` só é `null` sem sessão no status; aí o POST decide.
  const accountSpent = status.accountRemaining !== null && status.accountRemaining <= 0;
  const canConvert = !status.locked && status.dailyRemaining > 0 && !accountSpent;
  // O acompanhado é a versão mais nova do run; os demais vêm da lista.
  const shown =
    run && run.id === selectedId ? run : (runs.find((r) => r.id === selectedId) ?? null);
  // Enquanto o run acompanhado não chega a um estado final, não há o que converter.
  const tracking = runId !== null && !tracked.stopped && (run === null || isActiveRun(run));
  const notice = status.locked
    ? LOCK_NOTICE
    : accountSpent
      ? ACCOUNT_NOTICE
      : status.dailyRemaining <= 0
        ? QUOTA_NOTICE
        : null;

  return (
    <div>
      {intro}
      {notice && <p className="zc-notice">{notice}</p>}
      {canConvert && status.accountRemaining !== null && (
        <p className="zc-muted">
          Você ainda tem {status.accountRemaining}{' '}
          {status.accountRemaining === 1 ? 'conversão' : 'conversões'} hoje.
        </p>
      )}
      {/* Com uma conversão ativa, a tela mostra a conversão em vez da escolha. */}
      {!tracking && (
        <ul className="clip-list">
          {demoClips.map((clip) => (
            <li key={clip.slug}>
              {/* Decorativo: o título ao lado já identifica o clipe. */}
              <img
                className="clip-poster"
                src={mediaUrl(clip.posterPath)}
                alt=""
                width={1280}
                height={720}
                loading="lazy"
              />
              <span>{clip.title}</span>
              <span className="zc-muted">{clip.durationSeconds} s</span>
              <ClipCredit clip={clip} />
              {status.convertedToday.includes(clip.slug) ? (
                <button
                  type="button"
                  className="zc-button"
                  aria-label={`${clip.title}: convertido hoje`}
                  disabled
                >
                  Convertido hoje
                </button>
              ) : (
                canConvert && (
                  <button
                    type="button"
                    className="zc-button"
                    aria-label={`Converter ${clip.title}`}
                    disabled={busy}
                    onClick={() => convert(clip.slug)}
                  >
                    Converter
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {convertError && (
        <p role="alert" className="zc-form-error">
          {convertError}
        </p>
      )}
      {tracked.error && (
        <p role="alert" className="zc-form-error">
          {tracked.error}
        </p>
      )}
      {tracked.retryable && (
        <button type="button" className="zc-button" onClick={tracked.restart}>
          Tentar de novo
        </button>
      )}
      {/* Sempre montada, para anunciar já o primeiro estado; só o estado geral, não cada consulta. */}
      <p role="status" aria-live="polite">
        {shown ? `Estado da conversão: ${runLabel(shown)}` : ''}
      </p>
      {shown && <RunXray run={shown} />}
      {runs.length > 0 && (
        <RunHistory runs={runs} selectedId={selectedId} onSelect={setSelectedId} />
      )}
    </div>
  );
}
