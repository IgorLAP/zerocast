'use client';

import { useRef, type KeyboardEvent } from 'react';
import { QualitySelect } from './quality-select';
import { useHls } from './use-hls';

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
}

const SEEK_SECONDS = 5;

export function VideoPlayer({ src, poster, title, subtitles }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const defaultTrackRef = useRef<HTMLTrackElement | null>(null);
  const { levels, currentLevel, setLevel, error } = useHls(videoRef, src);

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
        if (document.fullscreenElement) void document.exitFullscreen();
        else void video.requestFullscreen();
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
    <div className="player" data-testid="player" tabIndex={0} onKeyDown={handleKeyDown}>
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
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
