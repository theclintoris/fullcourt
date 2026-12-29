import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  ExternalLink,
  Maximize2,
  Minimize2,
  RefreshCw,
  Tv,
  X,
} from 'lucide-react';
import { fetchVideoStreams, openExternalStream } from '../lib/api.js';
import { formatStreamDetails } from '../lib/video-match.js';
import { useElementFullscreen, useHlsStream } from '../lib/video-player.js';
import { teamName } from '../lib/format.js';
import VideoStatsOverlay from './VideoStatsOverlay.jsx';
import { ErrorState, LiveDot, LoadingLabel, TeamLogo } from './ui.jsx';

export default function GameVideoPane({
  game,
  videoGame,
  configured,
  lookupLoading,
  lookupError,
  onRetryLookup,
  onClose,
  onOpenWatchTab,
}) {
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const [streamsData, setStreamsData] = useState(null);
  const [streamsLoading, setStreamsLoading] = useState(false);
  const [streamsError, setStreamsError] = useState(null);
  const [selectedStreamId, setSelectedStreamId] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);

  const loadStreams = useCallback(async (force = false) => {
    if (!videoGame) {
      setStreamsData(null);
      setStreamsError(null);
      setSelectedStreamId(null);
      return;
    }
    setStreamsLoading(true);
    setStreamsError(null);
    try {
      const { data } = await fetchVideoStreams(videoGame.id, videoGame.type, force);
      setStreamsData(data);
      const list = data?.streams || [];
      setSelectedStreamId((prev) =>
        prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id || null),
      );
    } catch (error) {
      setStreamsError(error);
      setStreamsData(null);
      setSelectedStreamId(null);
    } finally {
      setStreamsLoading(false);
    }
  }, [videoGame?.id, videoGame?.type]);

  useEffect(() => {
    loadStreams(false);
  }, [loadStreams]);

  const streams = streamsData?.streams || [];
  const activeStreamIndex = Math.max(0, streams.findIndex((s) => s.id === selectedStreamId));
  const activeStream = streams[activeStreamIndex] || null;
  const { status, errorText } = useHlsStream(videoRef, activeStream, attempt, { compact: false });
  const { isFullscreen, toggleFullscreen } = useElementFullscreen(stageRef, videoRef);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  const handleReload = () => {
    setAttempt((value) => value + 1);
    if (videoGame) loadStreams(true);
    else onRetryLookup?.();
  };

  const handleNextFeed = () => {
    if (streams.length < 2) return;
    setSelectedStreamId(streams[(activeStreamIndex + 1) % streams.length].id);
  };

  const handleCopyUrl = async () => {
    if (!activeStream?.url) return;
    try {
      await navigator.clipboard.writeText(activeStream.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const title = videoGame?.name || `${teamName(game?.away, false)} vs ${teamName(game?.home, false)}`;

  return (
    <section className="game-video-pane" aria-label={`Live video for ${title}`}>
      <div className="game-video-head">
        <div className="game-video-title">
          <div className="game-video-logos" aria-hidden="true">
            {game?.away ? <TeamLogo team={game.away} size={22} /> : null}
            <span>vs</span>
            {game?.home ? <TeamLogo team={game.home} size={22} /> : null}
          </div>
          <div className="game-video-title-copy">
            <span className="game-video-kicker">
              <LiveDot /> {videoGame ? 'LIVE STREAM' : 'GAME VIDEO'}
            </span>
            <strong>{title}</strong>
          </div>
        </div>
        <div className="game-video-head-actions">
          {game ? (
            <button
              type="button"
              className={`button button--small ${statsOpen ? 'button--primary' : 'button--ghost'}`}
              onClick={() => setStatsOpen((val) => !val)}
              aria-pressed={statsOpen}
              title="Toggle quick stats overlay (S)"
            >
              <BarChart3 size={13} /> Stats
            </button>
          ) : null}
          {activeStream?.url ? (
            <>
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen video'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen video'}
              >
                {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={handleReload}
                title="Reload stream"
                aria-label="Reload stream"
              >
                <RefreshCw size={13} />
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={onClose}
            aria-label="Close video panel"
          >
            <X size={14} /> Close
          </button>
        </div>
      </div>

      {!configured && !lookupLoading ? (
        <div className="game-video-empty">
          <Tv size={28} aria-hidden="true" />
          <h3>Stream source not configured</h3>
          <p>Connect your Stremio sports addon manifest URL in the Watch tab to play live games here.</p>
          {onOpenWatchTab ? (
            <button type="button" className="button button--primary button--small" onClick={onOpenWatchTab}>
              Open Watch tab
            </button>
          ) : null}
        </div>
      ) : null}

      {configured && lookupLoading && !videoGame ? (
        <div className="game-video-empty">
          <LoadingLabel>Looking for a live stream…</LoadingLabel>
        </div>
      ) : null}

      {configured && !lookupLoading && lookupError && !videoGame ? (
        <div className="game-video-empty">
          <ErrorState
            compact
            title="Could not check live streams"
            error={lookupError}
            onRetry={onRetryLookup}
          />
        </div>
      ) : null}

      {configured && !lookupLoading && !lookupError && !videoGame ? (
        <div className="game-video-empty">
          <Tv size={28} aria-hidden="true" />
          <h3>No live stream available</h3>
          <p>No matching stream for {title} is live in your addon right now.</p>
          <div className="watch-overlay-actions">
            <button type="button" className="button button--primary button--small" onClick={onRetryLookup}>
              <RefreshCw size={13} /> Check again
            </button>
            {onOpenWatchTab ? (
              <button type="button" className="button button--ghost button--small" onClick={onOpenWatchTab}>
                Open Watch tab
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {videoGame ? (
        <>
          <div
            ref={stageRef}
            className="watch-stage game-video-stage"
            onDoubleClick={(event) => {
              if (event.target === videoRef.current) toggleFullscreen();
            }}
          >
            <video
              ref={videoRef}
              className="watch-video"
              controls
              controlsList="nofullscreen"
              playsInline
              poster={videoGame.background || videoGame.poster || undefined}
            />
            <div className="vso-stage-actions">
              <button
                type="button"
                className="vso-stage-toggle"
                onClick={(event) => { event.stopPropagation(); toggleFullscreen(); }}
                title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen with stats overlay (F)'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen video with stats overlay'}
              >
                {isFullscreen ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
                <span>{isFullscreen ? 'Exit' : 'Full'}</span>
              </button>
              {game && !statsOpen ? (
                <button
                  type="button"
                  className="vso-stage-toggle"
                  onClick={(event) => { event.stopPropagation(); setStatsOpen(true); }}
                  title="Show quick stats overlay (S)"
                  aria-label="Show quick stats overlay"
                >
                  <BarChart3 size={13} aria-hidden="true" />
                  <span>Stats</span>
                </button>
              ) : null}
            </div>
            {game ? (
              <VideoStatsOverlay
                videoGame={videoGame}
                initialGame={game}
                open={statsOpen}
                onToggle={() => setStatsOpen((val) => !val)}
                onClose={() => setStatsOpen(false)}
                hideClosedToggle
                enableShortcut
              />
            ) : null}
            {(streamsLoading || status === 'loading') ? (
              <div className="watch-overlay watch-overlay--loading" role="status">
                <span className="loading-spinner" aria-hidden="true" />
                <span>Connecting to live feed…</span>
              </div>
            ) : null}
            {!streamsLoading && (streamsError || status === 'error') ? (
              <div className="watch-overlay watch-overlay--error" role="alert">
                <Tv size={24} aria-hidden="true" />
                <strong>Stream unavailable</strong>
                <p>{streamsError?.message || errorText}</p>
                <div className="watch-overlay-actions">
                  <button type="button" className="button button--primary button--small" onClick={handleReload}>
                    <RefreshCw size={13} /> Retry
                  </button>
                  {streams.length > 1 ? (
                    <button type="button" className="button button--ghost button--small" onClick={handleNextFeed}>
                      Next feed
                    </button>
                  ) : null}
                  {activeStream?.url ? (
                    <button
                      type="button"
                      className="button button--ghost button--small"
                      onClick={() => openExternalStream(activeStream.url).catch(() => {})}
                    >
                      <ExternalLink size={13} /> External player
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <div className="game-video-feeds">
            <div className="game-video-feeds-bar">
              <span>
                {streamsLoading
                  ? 'Loading feeds…'
                  : `${streams.length} playable${streamsData?.hiddenLockedCount ? ` · ${streamsData.hiddenLockedCount} locked hidden` : ''}`}
              </span>
              {activeStream?.url ? (
                <div className="game-video-util-actions">
                  <button type="button" className="button button--ghost button--small" onClick={handleCopyUrl}>
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? 'Copied' : 'Copy URL'}
                  </button>
                  <button
                    type="button"
                    className="button button--ghost button--small"
                    onClick={() => openExternalStream(activeStream.url).catch(() => {})}
                  >
                    <ExternalLink size={12} /> External
                  </button>
                </div>
              ) : null}
            </div>
            {streams.length > 0 ? (
              <div className="game-video-feed-chips" role="radiogroup" aria-label="Stream feeds">
                {streams.map((stream) => {
                  const selected = stream.id === activeStream?.id;
                  return (
                    <button
                      type="button"
                      key={stream.id}
                      role="radio"
                      aria-checked={selected}
                      className={`watch-feed-chip ${selected ? 'is-active' : ''}`}
                      onClick={() => setSelectedStreamId(stream.id)}
                    >
                      <div className="watch-feed-chip-top">
                        <strong>{stream.label}</strong>
                        {stream.quality ? <span className="watch-quality-pill">{stream.quality}</span> : null}
                      </div>
                      <small>{formatStreamDetails(stream)}</small>
                    </button>
                  );
                })}
              </div>
            ) : !streamsLoading && !streamsError ? (
              <p className="watch-feeds-empty">No unlocked HLS feeds are available for this game right now.</p>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
