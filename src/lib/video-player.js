import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';

const WAITING_SPINNER_DELAY_MS = 450;

export function buildHlsConfig({ compact = false } = {}) {
  return {
    enableWorker: true,
    lowLatencyMode: false,
    backBufferLength: compact ? 15 : 30,
    maxBufferLength: compact ? 20 : 40,
    maxMaxBufferLength: compact ? 45 : 90,
    liveSyncDurationCount: 3,
    liveMaxLatencyDurationCount: 8,
    capLevelToPlayerSize: true,
    startLevel: -1,
    // Harden playback against IPTV MPEG-TS discontinuities, mid-GOP cuts, and HE-AAC drift.
    maxBufferHole: 0.6,
    nudgeOffset: 0.25,
    nudgeMaxRetry: 8,
    highBufferWatchdogPeriod: 2,
    stretchShortVideoTrack: true,
    maxAudioFramesDrift: 4,
    manifestLoadingMaxRetry: 3,
    levelLoadingMaxRetry: 6,
    fragLoadingMaxRetry: 6,
  };
}

export function useHlsStream(videoRef, stream, attempt, { compact = false } = {}) {
  const hlsRef = useRef(null);
  const [status, setStatus] = useState('idle');
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream?.url) {
      setStatus('idle');
      setErrorText('');
      return undefined;
    }

    let destroyed = false;
    let retriedNetwork = false;
    let retriedMedia = false;
    let lastGapJumpAt = 0;
    let waitingTimer = null;

    const clearWaitingTimer = () => {
      if (waitingTimer) {
        window.clearTimeout(waitingTimer);
        waitingTimer = null;
      }
    };

    const cleanup = () => {
      clearWaitingTimer();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };

    cleanup();
    setStatus('loading');
    setErrorText('');

    const startPlay = () => {
      video.play().catch(() => {
        if (!destroyed) setStatus('ready');
      });
    };

    const onPlaying = () => {
      clearWaitingTimer();
      if (!destroyed) {
        setStatus('playing');
        setErrorText('');
      }
    };
    const onWaiting = () => {
      if (destroyed || waitingTimer) return;
      waitingTimer = window.setTimeout(() => {
        waitingTimer = null;
        if (!destroyed && video.readyState < 3) {
          setStatus('loading');
        }
      }, WAITING_SPINNER_DELAY_MS);
    };
    const onCanPlay = () => {
      clearWaitingTimer();
      if (!destroyed) setStatus((prev) => (prev === 'playing' ? prev : 'ready'));
    };
    const onVideoError = () => {
      clearWaitingTimer();
      if (!destroyed) {
        setStatus('error');
        setErrorText('This stream could not play inside the app. Try another feed or open it externally.');
      }
    };

    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onVideoError);

    if (stream.isHls && Hls.isSupported()) {
      const hls = new Hls(buildHlsConfig({ compact }));
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!destroyed) startPlay();
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (destroyed) return;
        if (!data?.fatal) {
          if (data?.details === 'bufferStalledError' && video.buffered.length > 0) {
            const nowMs = Date.now();
            if (nowMs - lastGapJumpAt >= 1500) {
              const t = video.currentTime;
              for (let i = 0; i < video.buffered.length; i += 1) {
                const start = video.buffered.start(i);
                if (start > t + 0.05 && start - t < 6) {
                  lastGapJumpAt = nowMs;
                  video.currentTime = start + 0.05;
                  break;
                }
              }
            }
          }
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !retriedNetwork) {
          retriedNetwork = true;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !retriedMedia) {
          retriedMedia = true;
          hls.recoverMediaError();
          return;
        }
        setStatus('error');
        setErrorText(
          data.details === 'manifestLoadError' || data.details === 'manifestLoadTimeOut'
            ? 'Could not reach this feed. It may have expired — try reloading or switching feeds.'
            : 'Playback stopped on this feed. Try another feed or open it externally.',
        );
        hls.destroy();
        hlsRef.current = null;
      });

      hls.loadSource(stream.url);
      hls.attachMedia(video);
    } else if (!stream.isHls || video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = stream.url;
      startPlay();
    } else {
      setStatus('error');
      setErrorText('HLS video playback is not supported on this device. Open the stream in VLC or MPV.');
    }

    return () => {
      destroyed = true;
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onVideoError);
      cleanup();
    };
  }, [videoRef, stream?.url, stream?.isHls, attempt, compact]);

  return { status, errorText };
}

export function useElementFullscreen(targetRef, fallbackRef = null) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      const current = document.fullscreenElement || document.webkitFullscreenElement;
      // If a browser/native control put only <video> into fullscreen, promote to the stage container so overlays stay visible.
      if (current && fallbackRef && current === fallbackRef.current && targetRef.current && targetRef.current !== current) {
        const stage = targetRef.current;
        if (stage.requestFullscreen) {
          stage.requestFullscreen().catch(() => {});
        } else if (stage.webkitRequestFullscreen) {
          stage.webkitRequestFullscreen();
        }
      }
      setIsFullscreen(Boolean(
        current && (current === targetRef.current || (fallbackRef && current === fallbackRef.current)),
      ));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, [targetRef, fallbackRef]);

  const toggleFullscreen = useCallback(async () => {
    const current = document.fullscreenElement || document.webkitFullscreenElement;
    try {
      if (current) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      } else {
        const target = targetRef.current || fallbackRef?.current;
        if (target?.requestFullscreen) await target.requestFullscreen();
        else if (target?.webkitRequestFullscreen) await target.webkitRequestFullscreen();
        else if (fallbackRef?.current?.webkitEnterFullscreen) fallbackRef.current.webkitEnterFullscreen();
      }
    } catch {
      // Ignore fullscreen rejections if blocked by platform policy.
    }
  }, [targetRef, fallbackRef]);

  return { isFullscreen, toggleFullscreen };
}
