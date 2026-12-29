'use client';

import { findDemoClip } from '@zerocast/catalog';
import type { PipelineRenditionView, PipelineRunView } from '@zerocast/contracts';
import { ClipCredit } from '../../components/clip-credit';
import { VideoPlayer } from '../../components/player/video-player';
import { mediaUrl } from '../../lib/media-url';
import { isActiveRun } from './use-pipeline-run';

const EXPIRED_NOTICE = 'O vídeo convertido foi apagado; converta de novo para assistir.';

const RUN_LABELS: Record<PipelineRunView['status'], string> = {
  queued: 'Na fila',
  processing: 'Convertendo',
  ready: 'Pronto',
  failed: 'Falhou',
};

const RENDITION_LABELS: Record<PipelineRenditionView['status'], string> = {
  queued: 'Na fila',
  processing: 'Convertendo',
  done: 'Concluída',
  failed: 'Falhou',
};

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

const EMPTY = '—';
/** Texto acessível ao lado do cronômetro, cujo tempo é `aria-hidden`. */
const RUNNING_TEXT = 'em andamento';

function seconds(ms: number | null): string {
  return ms === null ? EMPTY : `${decimal.format(ms / 1000)} s`;
}

function size(bytes: number | null): string {
  if (bytes === null) return EMPTY;
  if (bytes < 1_000_000) return `${integer.format(bytes / 1000)} KB`;
  return `${decimal.format(bytes / 1_000_000)} MB`;
}

/**
 * Estado geral do run em pt-BR: na fila → convertendo → montando → pronto
 * ("Pronto (3 de 4 qualidades)" no pronto parcial).
 */
export function runLabel(run: PipelineRunView): string {
  const total = run.renditions.length;
  const done = run.renditions.filter((r) => r.status === 'done').length;
  if (run.assembling) return 'Montando';
  if (run.status === 'ready' && done < total) return `Pronto (${done} de ${total} qualidades)`;
  return RUN_LABELS[run.status];
}

/** Milissegundos desde a criação do run; `null` se o instante ainda não existe. */
function sinceCreated(run: PipelineRunView, at: number | null): number | null {
  return at === null ? null : at - Date.parse(run.createdAt);
}

/**
 * Etapas do job (criado, primeira qualidade iniciada, última concluída, pronto), contadas da
 * criação. A última concluída só aparece quando todas as qualidades terminaram.
 */
function timeline(run: PipelineRunView): { label: string; ms: number | null }[] {
  const started = run.renditions.flatMap((r) => (r.startedAt ? [Date.parse(r.startedAt)] : []));
  const finished = run.renditions.flatMap((r) => (r.finishedAt ? [Date.parse(r.finishedAt)] : []));
  const allFinished = run.renditions.length > 0 && finished.length === run.renditions.length;
  return [
    { label: 'Criado', ms: 0 },
    {
      label: 'Primeira qualidade iniciada',
      ms: sinceCreated(run, started.length > 0 ? Math.min(...started) : null),
    },
    {
      label: 'Última qualidade concluída',
      ms: sinceCreated(run, allFinished ? Math.max(...finished) : null),
    },
    {
      label: 'Pronto',
      ms: sinceCreated(run, run.status === 'ready' && run.readyAt ? Date.parse(run.readyAt) : null),
    },
  ];
}

/**
 * Raio-x de um run: métricas por qualidade e, quando pronto, o player.
 * O estado geral é anunciado pela região viva persistente de `PipelineDemo`.
 */
export function RunXray({ run }: { run: PipelineRunView }) {
  // Inclui clipes aposentados: runs antigos continuam exibíveis.
  const clip = findDemoClip(run.clipSlug);
  const title = clip?.title ?? run.clipSlug;
  const totalMs =
    run.status === 'ready' && run.readyAt
      ? Date.parse(run.readyAt) - Date.parse(run.createdAt)
      : null;
  const active = isActiveRun(run);
  const masterUrlPath = run.status === 'ready' && !run.expired ? run.masterUrlPath : null;

  return (
    <section className="xray" aria-labelledby="xray-title">
      <h2 id="xray-title">{title}</h2>
      {clip && <ClipCredit clip={clip} />}
      {run.status === 'failed' && (
        <p role="alert" className="zc-form-error">
          {run.error ?? 'A conversão falhou.'}
        </p>
      )}
      <div className="xray-table">
        <table className="zc-table">
          <caption>Raio-x por qualidade</caption>
          <thead>
            <tr>
              <th scope="col">Qualidade</th>
              <th scope="col">Estado</th>
              <th scope="col">Na fila</th>
              <th scope="col">Conversão</th>
              <th scope="col">Tamanho</th>
              <th scope="col">Segmentos</th>
            </tr>
          </thead>
          <tbody>
            {run.renditions.map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.name}</th>
                <td>
                  <span>{RENDITION_LABELS[r.status]}</span>
                  {r.error && <span className="zc-muted xray-reason">{r.error}</span>}
                </td>
                <td>{seconds(r.queuedMs)}</td>
                <td>
                  {/* Convertendo: o cronômetro corre; ao terminar, fica a duração medida. */}
                  {r.status === 'processing' && r.startedAt ? (
                    <>
                      <zc-status status="processing" started-at={r.startedAt} />
                      <span className="zc-visually-hidden">{RUNNING_TEXT}</span>
                    </>
                  ) : (
                    seconds(r.durationMs)
                  )}
                </td>
                <td>{size(r.outputBytes)}</td>
                <td>{r.segmentCount === null ? EMPTY : r.segmentCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ol className="xray-timeline" aria-label="Linha do tempo">
        {timeline(run).map((step) => (
          <li key={step.label}>{`${step.label}: ${seconds(step.ms)}`}</li>
        ))}
      </ol>
      {totalMs !== null && <p>Tempo total: {seconds(totalMs)}</p>}
      {active && (
        <p>
          Tempo total: <zc-status status={run.status} started-at={run.createdAt} />
          <span className="zc-visually-hidden">{RUNNING_TEXT}</span>
        </p>
      )}
      {run.status === 'ready' && run.expired && <p className="zc-muted">{EXPIRED_NOTICE}</p>}
      {masterUrlPath && (
        <VideoPlayer
          src={mediaUrl(masterUrlPath)}
          poster={clip ? mediaUrl(clip.posterPath) : ''}
          title={title}
          subtitles={[]}
        />
      )}
    </section>
  );
}
