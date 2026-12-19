'use client';

import { getDemoClip } from '@zerocast/catalog';
import type { PipelineRenditionView, PipelineRunView } from '@zerocast/contracts';
import { VideoPlayer } from '../../components/player/video-player';
import { mediaUrl } from '../../lib/media-url';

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

function seconds(ms: number | null): string {
  return ms === null ? EMPTY : `${decimal.format(ms / 1000)} s`;
}

function size(bytes: number | null): string {
  if (bytes === null) return EMPTY;
  if (bytes < 1_000_000) return `${integer.format(bytes / 1000)} KB`;
  return `${decimal.format(bytes / 1_000_000)} MB`;
}

function runLabel(run: PipelineRunView): string {
  const total = run.renditions.length;
  const done = run.renditions.filter((r) => r.status === 'done').length;
  if (run.status === 'ready' && done < total) return `Pronto (${done} de ${total} qualidades)`;
  return RUN_LABELS[run.status];
}

/** Raio-x de um run: estado geral, métricas por qualidade e, quando pronto, o player. */
export function RunXray({ run }: { run: PipelineRunView }) {
  const clip = getDemoClip(run.clipSlug);
  const title = clip?.title ?? run.clipSlug;
  const totalMs =
    run.status === 'ready' && run.readyAt
      ? Date.parse(run.readyAt) - Date.parse(run.createdAt)
      : null;
  const masterUrlPath = run.status === 'ready' && !run.expired ? run.masterUrlPath : null;

  return (
    <section className="xray" aria-labelledby="xray-title">
      <h2 id="xray-title">{title}</h2>
      {/* Só o estado geral fica na região viva: as métricas mudam a cada consulta. */}
      <p role="status" aria-live="polite" className="xray-status">
        Estado: {runLabel(run)}
      </p>
      {run.status === 'failed' && (
        <p role="alert" className="form-error">
          {run.error ?? 'A conversão falhou.'}
        </p>
      )}
      <div className="xray-table">
        <table>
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
                  {r.error && <span className="muted xray-reason">{r.error}</span>}
                </td>
                <td>{seconds(r.queuedMs)}</td>
                <td>{seconds(r.durationMs)}</td>
                <td>{size(r.outputBytes)}</td>
                <td>{r.segmentCount === null ? EMPTY : r.segmentCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalMs !== null && <p>Tempo total: {seconds(totalMs)}</p>}
      {run.status === 'ready' && run.expired && <p className="muted">{EXPIRED_NOTICE}</p>}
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
