'use client';

import Hls from 'hls.js';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  ERROR_MESSAGES,
  HLS_CONFIG,
  labelForWidth,
  type PlayerError,
  type PlayerErrorKind,
  type QualityLevel,
} from './hls-config';

const NATIVE_HLS_TYPE = 'application/vnd.apple.mpegurl';

const toError = (kind: PlayerErrorKind): PlayerError => ({ kind, message: ERROR_MESSAGES[kind] });

export function useHls(video: RefObject<HTMLVideoElement | null>, src: string) {
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [currentLevel, setCurrentLevel] = useState<number | 'auto'>('auto');
  const [error, setError] = useState<PlayerError | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  useEffect(() => {
    const element = video.current;
    if (!element) return;

    setLevels([]);
    setCurrentLevel('auto');
    setError(null);

    if (Hls.isSupported()) {
      const hls = new Hls(HLS_CONFIG);
      hlsRef.current = hls;
      let triedRecovery = false;

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        setLevels(
          data.levels
            .map((level, index) => ({
              index,
              width: level.width,
              height: level.height,
              bitrate: level.bitrate,
              label: labelForWidth(level.width),
            }))
            .sort((a, b) => b.width - a.width || b.bitrate - a.bitrate),
        );
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          setError(toError('network'));
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !triedRecovery) {
          triedRecovery = true;
          hls.recoverMediaError();
        } else {
          setError(toError('media'));
        }
      });

      hls.loadSource(src);
      hls.attachMedia(element);

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    if (element.canPlayType(NATIVE_HLS_TYPE)) {
      const onError = () => {
        const code = element.error?.code;
        // 404 no manifesto aparece como MEDIA_ERR_SRC_NOT_SUPPORTED (4).
        setError(toError(code === 2 || code === 4 ? 'network' : 'media'));
      };
      element.addEventListener('error', onError);
      element.src = src;
      return () => {
        element.removeEventListener('error', onError);
        element.removeAttribute('src');
        element.load();
      };
    }
    setError(toError('unsupported'));
    return undefined;
  }, [video, src]);

  const setLevel = useCallback((level: number | 'auto') => {
    if (hlsRef.current) hlsRef.current.currentLevel = level === 'auto' ? -1 : level;
    setCurrentLevel(level);
  }, []);

  return { levels, currentLevel, setLevel, error };
}
