'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatTimestamp } from '../../lib/progress';
import { QualitySelect } from './quality-select';
import { useHls } from './use-hls';
import { useWatchProgress } from './use-watch-progress';

interface Subtitle {
  src: string;
  lang: string;
  label: string;
  default?: boolean;
}

interface Props {
  src: string;
  poster: string;
  title: string;
  subtitles: Subtitle[];
  filmSlug?: string;
}

const SEEK_SECONDS = 5;

type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

// iOS/iPadOS Safari não tem requestFullscreen em <video>; usa webkitEnterFullscreen quando existir.
function toggleFullscreen(video: HTMLVideoElement) {
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
  } else if (typeof video.requestFullscreen === 'function') {
    void video.requestFullscreen().catch(() => undefined);
  } else {
    (video as IosVideo).webkitEnterFullscreen?.();
  }
}

export function VideoPlayer({ src, poster, title, subtitles, filmSlug }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const defaultTrackRef = useRef<HTMLTrackElement | null>(null);
  const { levels, currentLevel, setLevel, error } = useHls(videoRef, src);
  const { resumeAt } = useWatchProgress(videoRef, filmSlug);
  const [dismissed, setDismissed] = useState(false);

  // Posiciona uma única vez; depois disso as escolhas do usuário não são disputadas.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || resumeAt === null || dismissed) return;
    if (video.readyState >= 1) {
      video.currentTime = resumeAt;
      return;
    }
    const onMetadata = () => {
      video.currentTime = resumeAt;
    };
    video.addEventListener('loadedmetadata', onMetadata, { once: true });
    return () => video.removeEventListener('loadedmetadata', onMetadata);
  }, [resumeAt, dismissed]);

  function restart() {
    if (videoRef.current) videoRef.current.currentTime = 0;
    setDismissed(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const video = videoRef.current;
    // Só atua com o foco no contêiner ou no vídeo; outros controles (ex.: o seletor) mantêm o próprio comportamento.
    if (!video || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target !== event.currentTarget && event.target !== video) return;

    switch (event.key) {
      case ' ':
      case 'k':
      case 'K':
        if (video.paused) void video.play().catch(() => undefined);
        else video.pause();
        break;
      case 'ArrowLeft':
        video.currentTime = Math.max(0, video.currentTime - SEEK_SECONDS);
        break;
      case 'ArrowRight':
        video.currentTime += SEEK_SECONDS;
        break;
      case 'm':
      case 'M':
        video.muted = !video.muted;
        break;
      case 'f':
      case 'F':
        toggleFullscreen(video);
        break;
      case 'c':
      case 'C': {
        const track = defaultTrackRef.current?.track;
        if (track) track.mode = track.mode === 'showing' ? 'hidden' : 'showing';
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div
      className="player"
      data-testid="player"
      role="region"
      aria-label={`Player: ${title}`}
      aria-keyshortcuts="Space k ArrowLeft ArrowRight m f c"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <video
        ref={videoRef}
        controls
        playsInline
        crossOrigin="anonymous"
        preload="metadata"
        poster={poster}
        aria-label={title}
      >
        {subtitles.map((subtitle) => (
          <track
            key={subtitle.lang}
            ref={subtitle.default ? defaultTrackRef : undefined}
            kind="subtitles"
            src={subtitle.src}
            srcLang={subtitle.lang}
            label={subtitle.label}
            default={subtitle.default}
          />
        ))}
      </video>
      <QualitySelect levels={levels} value={currentLevel} onChange={setLevel} />
      {resumeAt !== null && !dismissed && (
        <p className="resume-notice">
          <span>Continuando de {formatTimestamp(resumeAt)}</span>{' '}
          <button type="button" className="zc-link-button" onClick={restart}>
            Começar do início
          </button>
        </p>
      )}
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
