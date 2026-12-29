import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Check,
  Copy,
  Expand,
  ExternalLink,
  Grid2x2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Settings2,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  fetchVideoCatalog,
  fetchVideoMeta,
  fetchVideoSettings,
  fetchVideoStreams,
  openExternalStream,
  saveVideoSettings,
} from '../lib/api.js';
import { LeagueHeader, SourceNote } from './LeagueChrome.jsx';
import { ErrorState, LiveDot, LoadingLabel, Skeleton, TeamLogo } from './ui.jsx';

const POLL_MS = 60_000;
const MAX_MULTIVIEW = 4;

function formatStreamDetails(stream) {
  const parts = [];
  if (stream.quality) parts.push(stream.quality);
  if (stream.fps) parts.push(`${stream.fps} fps`);
  if (stream.bitrate) parts.push(stream.bitrate);
  if (stream.language) parts.push(stream.language);
  return parts.join(' · ') || 'Live HLS feed';
}

function useHlsStream(videoRef, stream, attempt, { compact = false } = {}) {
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

    const cleanup = () => {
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
      if (!destroyed) {
        setStatus('playing');
        setErrorText('');
      }
    };
    const onWaiting = () => {
      if (!destroyed) setStatus('loading');
    };
    const onCanPlay = () => {
      if (!destroyed) setStatus((prev) => (prev === 'playing' ? prev : 'ready'));
    };
    const onVideoError = () => {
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
      const hls = new Hls({
        enableWorker: false,
        lowLatencyMode: true,
        backBufferLength: compact ? 10 : 30,
        maxBufferLength: compact ? 10 : 20,
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!destroyed) startPlay();
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (destroyed || !data?.fatal) return;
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

function useElementFullscreen(targetRef, fallbackRef = null) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      const current = document.fullscreenElement || document.webkitFullscreenElement;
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

function StreamPlayer({ game, stream, meta, onRetry, onNextFeed, hasNextFeed, onCopyUrl, copied }) {
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const { status, errorText } = useHlsStream(videoRef, stream, attempt);
  const { isFullscreen, toggleFullscreen } = useElementFullscreen(stageRef, videoRef);

  const handleReload = () => {
    setAttempt((value) => value + 1);
    onRetry?.();
  };

  return (
    <section className="watch-player-card" aria-label={`Video player for ${game?.name || 'NBA game'}`}>
      <div
        ref={stageRef}
        className="watch-stage"
        onDoubleClick={(event) => {
          if (event.target === videoRef.current) toggleFullscreen();
        }}
      >
        <video
          ref={videoRef}
          className="watch-video"
          controls
          playsInline
          poster={game?.background || game?.poster || undefined}
        />

        {status === 'loading' ? (
          <div className="watch-overlay watch-overlay--loading" role="status">
            <span className="loading-spinner" aria-hidden="true" />
            <span>Connecting to live feed…</span>
          </div>
        ) : null}

        {status === 'error' ? (
          <div className="watch-overlay watch-overlay--error" role="alert">
            <Tv size={26} aria-hidden="true" />
            <strong>Stream unavailable</strong>
            <p>{errorText}</p>
            <div className="watch-overlay-actions">
              <button type="button" className="button button--primary button--small" onClick={handleReload}>
                <RefreshCw size={13} /> Retry feed
              </button>
              {hasNextFeed ? (
                <button type="button" className="button button--ghost button--small" onClick={onNextFeed}>
                  Try next feed
                </button>
              ) : null}
              {stream?.url ? (
                <button
                  type="button"
                  className="button button--ghost button--small"
                  onClick={() => openExternalStream(stream.url).catch(() => {})}
                >
                  <ExternalLink size={13} /> Open externally
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div className="watch-now-playing">
        <div className="watch-now-copy">
          <div className="watch-now-kicker">
            <LiveDot />
            <span>LIVE NBA</span>
            {meta?.releaseInfo && !/live/i.test(meta.releaseInfo) ? <em>· {meta.releaseInfo}</em> : null}
          </div>
          <div className="watch-now-title-row">
            {game?.teams?.length === 2 ? (
              <div className="watch-matchup-logos" aria-hidden="true">
                <TeamLogo team={game.teams[0]} size={30} />
                <span>vs</span>
                <TeamLogo team={game.teams[1]} size={30} />
              </div>
            ) : null}
            <h2>{game?.name}</h2>
          </div>
          <p>{stream ? `${stream.label} · ${formatStreamDetails(stream)}` : 'Select a playable feed below.'}</p>
        </div>
        {stream?.url ? (
          <div className="watch-now-actions">
            <button type="button" className="button button--ghost button--small" onClick={toggleFullscreen}>
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
            <button type="button" className="button button--ghost button--small" onClick={handleReload}>
              <RefreshCw size={13} /> Reload
            </button>
            <button type="button" className="button button--ghost button--small" onClick={() => onCopyUrl(stream.url)}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy URL'}
            </button>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => openExternalStream(stream.url).catch(() => {})}
            >
              <ExternalLink size={13} /> External player
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function MultiviewTile({
  game,
  isAudioActive,
  fitMode,
  onSelectAudio,
  onExpand,
  onRemove,
  onToggleFullscreen,
}) {
  const videoRef = useRef(null);
  const [streams, setStreams] = useState([]);
  const [feedIndex, setFeedIndex] = useState(0);
  const [loadingFeeds, setLoadingFeeds] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const loadTileStreams = useCallback(async (force = false) => {
    setLoadingFeeds(true);
    setFeedError('');
    try {
      const { data } = await fetchVideoStreams(game.id, game.type, force);
      const list = data?.streams || [];
      setStreams(list);
      setFeedIndex((prev) => (prev < list.length ? prev : 0));
      if (!list.length) setFeedError('No unlocked HLS feeds available.');
    } catch (error) {
      setStreams([]);
      setFeedError(error?.message || 'Could not load feeds.');
    } finally {
      setLoadingFeeds(false);
    }
  }, [game.id, game.type]);

  useEffect(() => {
    loadTileStreams(false);
  }, [loadTileStreams]);

  const activeStream = streams[feedIndex] || null;
  const { status, errorText } = useHlsStream(videoRef, activeStream, attempt, { compact: true });

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = !isAudioActive;
    }
  }, [isAudioActive, activeStream?.url]);

  const handleReload = (event) => {
    event.stopPropagation();
    setAttempt((value) => value + 1);
    loadTileStreams(true);
  };

  const handleCycleFeed = (event) => {
    event.stopPropagation();
    if (streams.length < 2) return;
    setFeedIndex((prev) => (prev + 1) % streams.length);
  };

  return (
    <div
      className={`watch-quad-tile ${isAudioActive ? 'is-audio-active' : ''}`}
      onClick={() => onSelectAudio(game.id)}
      onDoubleClick={onToggleFullscreen}
    >
      <video
        ref={videoRef}
        className={`watch-quad-video ${fitMode === 'cover' ? 'is-cover' : ''}`}
        muted={!isAudioActive}
        playsInline
        autoPlay
        poster={game.background || game.poster || undefined}
      />

      <div className="watch-quad-hud">
        <div className="watch-quad-label">
          {game.teams?.length === 2 ? (
            <>
              <TeamLogo team={game.teams[0]} size={18} />
              <span>{game.teams[0].abbreviation}</span>
              <em>-</em>
              <span>{game.teams[1].abbreviation}</span>
              <TeamLogo team={game.teams[1]} size={18} />
            </>
          ) : (
            <span>{game.name}</span>
          )}
          {activeStream?.quality ? (
            <span className="watch-quad-quality">{activeStream.quality}</span>
          ) : null}
        </div>
        <div className="watch-quad-controls">
          {streams.length > 1 ? (
            <button
              type="button"
              onClick={handleCycleFeed}
              title={`Switch feed (${feedIndex + 1}/${streams.length})`}
              aria-label={`Switch feed for ${game.name}`}
            >
              F{feedIndex + 1}/{streams.length}
            </button>
          ) : null}
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); onSelectAudio(game.id); }}
            title={isAudioActive ? 'Audio active' : 'Switch audio to this game'}
            aria-label={isAudioActive ? `Audio active for ${game.name}` : `Listen to ${game.name}`}
            className={isAudioActive ? 'is-on' : ''}
          >
            {isAudioActive ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          <button
            type="button"
            onClick={handleReload}
            title="Reload feed"
            aria-label={`Reload ${game.name}`}
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); onExpand(game.id); }}
            title="Open single view"
            aria-label={`Open ${game.name} in single view`}
          >
            <Expand size={12} />
          </button>
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); onRemove(game.id); }}
            title="Remove from multiview"
            aria-label={`Remove ${game.name} from multiview`}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {loadingFeeds || status === 'loading' ? (
        <div className="watch-quad-status" role="status">
          <span className="loading-spinner" aria-hidden="true" />
        </div>
      ) : null}

      {!loadingFeeds && (feedError || status === 'error') ? (
        <div className="watch-quad-error" role="alert">
          <strong>{game.teams?.length === 2 ? `${game.teams[0].abbreviation} vs ${game.teams[1].abbreviation}` : game.name}</strong>
          <p>{feedError || errorText}</p>
          <div className="watch-overlay-actions">
            <button type="button" className="button button--primary button--small" onClick={handleReload}>
              Retry
            </button>
            {streams.length > 1 ? (
              <button type="button" className="button button--ghost button--small" onClick={handleCycleFeed}>
                Next feed
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MultiviewGrid({
  games,
  allGames,
  activeAudioId,
  onSelectAudio,
  onAddGame,
  onRemoveGame,
  onExpandGame,
  onExitMultiview,
}) {
  const gridRef = useRef(null);
  const [fitMode, setFitMode] = useState('contain');
  const { isFullscreen, toggleFullscreen } = useElementFullscreen(gridRef);

  const count = games.length;
  const gridModifier = count <= 1 ? 'watch-quad-grid--1' : count === 2 ? 'watch-quad-grid--2' : 'watch-quad-grid--4';
  const availableToAdd = allGames.filter((entry) => !games.some((active) => active.id === entry.id));

  return (
    <section className="watch-quad-shell" aria-label="Multiview video player">
      <div className="watch-quad-toolbar">
        <div className="watch-quad-toolbar-info">
          <Grid2x2 size={15} aria-hidden="true" />
          <strong>Multiview ({count}/{MAX_MULTIVIEW})</strong>
          <span>Click any tile for audio · Double-click for fullscreen</span>
        </div>
        <div className="watch-quad-toolbar-actions">
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={() => setFitMode((prev) => (prev === 'contain' ? 'cover' : 'contain'))}
          >
            {fitMode === 'contain' ? 'Fill tiles' : 'Fit video'}
          </button>
          <button
            type="button"
            className="button button--primary button--small"
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          </button>
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={onExitMultiview}
          >
            Single view
          </button>
        </div>
      </div>

      <div ref={gridRef} className={`watch-quad-grid ${gridModifier}`}>
        {games.map((game) => (
          <MultiviewTile
            key={game.id}
            game={game}
            isAudioActive={game.id === activeAudioId}
            fitMode={fitMode}
            onSelectAudio={onSelectAudio}
            onExpand={onExpandGame}
            onRemove={onRemoveGame}
            onToggleFullscreen={toggleFullscreen}
          />
        ))}
        {count === 3 ? (
          <div className="watch-quad-empty-slot">
            {availableToAdd.length > 0 ? (
              <>
                <span className="watch-quad-empty-label">Add 4th game</span>
                <div className="watch-quad-add-list">
                  {availableToAdd.slice(0, 4).map((candidate) => (
                    <button
                      type="button"
                      key={candidate.id}
                      className="button button--ghost button--small"
                      onClick={() => onAddGame(candidate.id)}
                    >
                      <Plus size={12} />
                      {candidate.teams?.length === 2
                        ? `${candidate.teams[0].abbreviation} vs ${candidate.teams[1].abbreviation}`
                        : candidate.name}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <span className="watch-quad-empty-label">No 4th live NBA game right now</span>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function StreamSourceDialog({ open, settings, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [urlInput, setUrlInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setUrlInput('');
      setError('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await saveVideoSettings(urlInput.trim());
      onSaved(data);
      dialogRef.current?.close();
    } catch (err) {
      setError(err?.message || 'Could not save that manifest URL.');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await saveVideoSettings('');
      onSaved(data);
      dialogRef.current?.close();
    } catch (err) {
      setError(err?.message || 'Could not clear the manifest URL.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="game-alerts-dialog watch-source-dialog"
      aria-labelledby="watch-source-heading"
      onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}
    >
      <div className="game-alerts-heading">
        <Settings2 size={18} aria-hidden="true" />
        <h2 id="watch-source-heading">Stream source</h2>
        <button type="button" aria-label="Close stream source settings" disabled={saving} onClick={() => dialogRef.current?.close()}>
          <X size={18} />
        </button>
      </div>
      <form className="watch-source-form" onSubmit={handleSave}>
        <p className="game-alerts-note">
          Paste a Stremio sports addon <code>manifest.json</code> URL. It is stored only on this device
          and never committed to the repository.
        </p>
        {settings?.configured ? (
          <p className="watch-source-current">
            Current source: <span>{settings.maskedUrl}</span>
          </p>
        ) : null}
        <label className="watch-source-field">
          <span>Manifest URL</span>
          <input
            type="url"
            placeholder="https://example.com/.../manifest.json"
            value={urlInput}
            onChange={(event) => { setUrlInput(event.target.value); setError(''); }}
            required
          />
        </label>
        {error ? <p className="watch-source-error" role="alert">{error}</p> : null}
        <div className="game-alerts-actions">
          {settings?.configured ? (
            <button type="button" className="game-alerts-skip" disabled={saving} onClick={handleClear}>
              Remove source
            </button>
          ) : null}
          <button type="submit" disabled={saving || !urlInput.trim()}>
            {saving ? 'Saving…' : 'Save source'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function GameCard({ game, active, quadSlot, multiviewMode, quadFull, onSelect, onToggleQuad }) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [game.poster]);

  const inQuad = quadSlot > 0;
  const disableAdd = multiviewMode && !inQuad && quadFull;

  return (
    <div className={`watch-game-card ${active ? 'is-active' : ''} ${inQuad ? 'is-in-quad' : ''}`}>
      <button
        type="button"
        className="watch-game-card-main"
        onClick={() => (multiviewMode ? onToggleQuad(game.id) : onSelect(game))}
        aria-pressed={multiviewMode ? inQuad : active}
        disabled={disableAdd}
      >
        <div className="watch-game-poster">
          {!imgFailed && game.poster ? (
            <img
              src={game.poster}
              alt=""
              loading="lazy"
              draggable="false"
              onError={() => setImgFailed(true)}
            />
          ) : game.teams?.length === 2 ? (
            <div className="watch-game-poster-fallback watch-game-poster-matchup">
              <TeamLogo team={game.teams[0]} size={46} />
              <span>vs</span>
              <TeamLogo team={game.teams[1]} size={46} />
            </div>
          ) : (
            <div className="watch-game-poster-fallback">
              <Tv size={22} aria-hidden="true" />
            </div>
          )}
          <span className="watch-game-badge">
            <LiveDot /> {game.isLive ? 'LIVE' : 'NBA'}
          </span>
          {multiviewMode && inQuad ? (
            <span className="watch-game-playing">Tile {quadSlot}</span>
          ) : !multiviewMode && active ? (
            <span className="watch-game-playing">
              <Play size={11} fill="currentColor" aria-hidden="true" /> Selected
            </span>
          ) : null}
        </div>
        <div className="watch-game-info">
          {game.teams?.length === 2 ? (
            <div className="watch-game-teams" aria-hidden="true">
              <TeamLogo team={game.teams[0]} size={22} />
              <span>{game.teams[0].abbreviation}</span>
              <em>vs</em>
              <TeamLogo team={game.teams[1]} size={22} />
              <span>{game.teams[1].abbreviation}</span>
            </div>
          ) : null}
          <strong>{game.name}</strong>
          <span>{game.releaseInfo || 'Live NBA matchup'}</span>
        </div>
      </button>
      {!multiviewMode ? (
        <button
          type="button"
          className="watch-game-quad-btn"
          onClick={() => onToggleQuad(game.id)}
          title="Open in multiview"
          aria-label={`Add ${game.name} to multiview`}
        >
          <Grid2x2 size={12} /> Multiview
        </button>
      ) : null}
    </div>
  );
}

export default function WatchLive() {
  const [settings, setSettings] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [setupUrl, setSetupUrl] = useState('');
  const [setupError, setSetupError] = useState('');
  const [setupSaving, setSetupSaving] = useState(false);

  const [catalog, setCatalog] = useState(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogRefreshing, setCatalogRefreshing] = useState(false);
  const [catalogError, setCatalogError] = useState(null);

  const [selectedGameId, setSelectedGameId] = useState(null);
  const [multiviewMode, setMultiviewMode] = useState(false);
  const [quadIds, setQuadIds] = useState([]);
  const [activeAudioId, setActiveAudioId] = useState(null);

  const [selectedMeta, setSelectedMeta] = useState(null);
  const [streamsData, setStreamsData] = useState(null);
  const [streamsLoading, setStreamsLoading] = useState(false);
  const [streamsError, setStreamsError] = useState(null);
  const [selectedStreamId, setSelectedStreamId] = useState(null);
  const [copied, setCopied] = useState(false);
  const hasCatalogRef = useRef(false);

  const loadCatalog = useCallback(async ({ force = false, silent = false } = {}) => {
    if (!silent) {
      setCatalogLoading(!hasCatalogRef.current);
      setCatalogRefreshing(hasCatalogRef.current);
    }
    setCatalogError(null);
    try {
      const { data } = await fetchVideoCatalog(force);
      hasCatalogRef.current = Boolean(data);
      setCatalog(data);
      const list = data?.games || [];
      if (list.length) {
        setSelectedGameId((prev) => (prev && list.some((g) => g.id === prev) ? prev : list[0].id));
        setQuadIds((prev) => {
          const valid = prev.filter((id) => list.some((g) => g.id === id));
          return valid;
        });
      } else {
        setSelectedGameId(null);
        setQuadIds([]);
        setMultiviewMode(false);
      }
    } catch (error) {
      setCatalogError(error);
    } finally {
      setCatalogLoading(false);
      setCatalogRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchVideoSettings()
      .then(({ data }) => {
        if (!active) return;
        setSettings(data);
        if (data?.configured) {
          loadCatalog({ force: false });
        } else {
          setCatalogLoading(false);
        }
      })
      .catch((error) => {
        if (!active) return;
        setCatalogError(error);
        setCatalogLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!settings?.configured) return undefined;
    let timer = null;
    const tick = async () => {
      if (document.visibilityState === 'visible') {
        await loadCatalog({ force: true, silent: true });
      }
      timer = window.setTimeout(tick, POLL_MS);
    };
    timer = window.setTimeout(tick, POLL_MS);
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [settings?.configured, loadCatalog]);

  const games = catalog?.games || [];
  const activeGame = useMemo(
    () => games.find((entry) => entry.id === selectedGameId) || null,
    [games, selectedGameId],
  );
  const quadGames = useMemo(
    () => quadIds.map((id) => games.find((entry) => entry.id === id)).filter(Boolean),
    [quadIds, games],
  );

  useEffect(() => {
    if (multiviewMode && quadGames.length && !quadGames.some((g) => g.id === activeAudioId)) {
      setActiveAudioId(quadGames[0].id);
    }
  }, [multiviewMode, quadGames, activeAudioId]);

  const loadStreams = useCallback(async (game, force = false) => {
    if (!game) {
      setStreamsData(null);
      setStreamsError(null);
      setSelectedStreamId(null);
      setSelectedMeta(null);
      return;
    }
    setStreamsLoading(true);
    setStreamsError(null);
    try {
      const [streamsRes, metaRes] = await Promise.all([
        fetchVideoStreams(game.id, game.type, force),
        fetchVideoMeta(game.id, game.type, force).catch(() => ({ data: null })),
      ]);
      setStreamsData(streamsRes.data);
      setSelectedMeta(metaRes.data);
      const list = streamsRes.data?.streams || [];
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
  }, []);

  useEffect(() => {
    if (multiviewMode || !settings?.configured || !activeGame) {
      if (!activeGame) {
        setStreamsData(null);
        setSelectedStreamId(null);
        setSelectedMeta(null);
      }
      return;
    }
    loadStreams(activeGame, false);
  }, [multiviewMode, settings?.configured, activeGame?.id, loadStreams]);

  const streams = streamsData?.streams || [];
  const activeStreamIndex = Math.max(0, streams.findIndex((s) => s.id === selectedStreamId));
  const activeStream = streams[activeStreamIndex] || null;

  const handleToggleMultiviewButton = () => {
    if (multiviewMode) {
      setMultiviewMode(false);
      return;
    }
    const ordered = [
      ...(selectedGameId ? [selectedGameId] : []),
      ...games.map((g) => g.id),
    ];
    const unique = [...new Set(ordered)].slice(0, MAX_MULTIVIEW);
    setQuadIds(unique);
    setActiveAudioId(unique[0] || null);
    setMultiviewMode(true);
  };

  const handleToggleQuadGame = (gameId) => {
    if (!multiviewMode) {
      const seed = selectedGameId && selectedGameId !== gameId ? [selectedGameId, gameId] : [gameId];
      const next = seed.slice(0, MAX_MULTIVIEW);
      setQuadIds(next);
      setActiveAudioId(next[0] || null);
      setMultiviewMode(true);
      return;
    }
    if (quadIds.includes(gameId)) {
      const next = quadIds.filter((id) => id !== gameId);
      setQuadIds(next);
      if (!next.length) setMultiviewMode(false);
      return;
    }
    if (quadIds.length >= MAX_MULTIVIEW) return;
    setQuadIds([...quadIds, gameId]);
  };

  const handleExpandGame = (gameId) => {
    setSelectedGameId(gameId);
    setMultiviewMode(false);
  };

  const handleNextFeed = () => {
    if (streams.length < 2) return;
    const next = streams[(activeStreamIndex + 1) % streams.length];
    setSelectedStreamId(next.id);
  };

  const handleCopyUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleSetupSubmit = async (event) => {
    event.preventDefault();
    setSetupSaving(true);
    setSetupError('');
    try {
      const { data } = await saveVideoSettings(setupUrl.trim());
      setSettings(data);
      setSetupUrl('');
      hasCatalogRef.current = false;
      setCatalog(null);
      setCatalogLoading(true);
      await loadCatalog({ force: true });
    } catch (err) {
      setSetupError(err?.message || 'Could not save that manifest URL.');
    } finally {
      setSetupSaving(false);
    }
  };

  const handleSettingsSaved = async (nextSettings) => {
    setSettings(nextSettings);
    hasCatalogRef.current = false;
    setCatalog(null);
    setSelectedGameId(null);
    setQuadIds([]);
    setMultiviewMode(false);
    setStreamsData(null);
    if (nextSettings.configured) {
      setCatalogLoading(true);
      await loadCatalog({ force: true });
    } else {
      setCatalogLoading(false);
    }
  };

  return (
    <div className={`league-page watch-page ${multiviewMode ? 'watch-page--multiview' : ''}`}>
      <LeagueHeader
        eyebrow="NBA · LIVE VIDEO"
        title="Watch live NBA games"
        description="Live NBA matchups only, streamed directly from your configured sports addon."
        actions={(
          <div className="watch-header-actions">
            {settings?.configured && games.length > 1 ? (
              <button
                type="button"
                className={`button button--small ${multiviewMode ? 'button--primary' : 'button--ghost'}`}
                onClick={handleToggleMultiviewButton}
              >
                <Grid2x2 size={14} />
                {multiviewMode ? `Exit multiview` : `Multiview (${Math.min(games.length, MAX_MULTIVIEW)})`}
              </button>
            ) : null}
            {settings?.configured ? (
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={() => loadCatalog({ force: true })}
                disabled={catalogRefreshing}
              >
                <RefreshCw size={14} className={catalogRefreshing ? 'is-spinning' : ''} />
                Refresh
              </button>
            ) : null}
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 size={14} /> Stream source
            </button>
          </div>
        )}
      />

      {settings && !settings.configured ? (
        <section className="watch-setup-card" aria-label="Configure stream source">
          <div className="watch-setup-icon" aria-hidden="true">
            <Radio size={26} />
          </div>
          <h2>Connect your stream manifest</h2>
          <p>
            Paste your Stremio sports addon <code>manifest.json</code> URL to list and play live
            NBA games inside FullCourt. It stays local to this device.
          </p>
          <form className="watch-setup-form" onSubmit={handleSetupSubmit}>
            <input
              type="url"
              placeholder="https://example.com/.../manifest.json"
              value={setupUrl}
              onChange={(event) => { setSetupUrl(event.target.value); setSetupError(''); }}
              aria-label="Stremio manifest URL"
              required
            />
            <button type="submit" className="button button--primary" disabled={setupSaving || !setupUrl.trim()}>
              {setupSaving ? 'Saving…' : 'Connect'}
            </button>
          </form>
          {setupError ? <p className="watch-source-error" role="alert">{setupError}</p> : null}
        </section>
      ) : null}

      {settings?.configured && catalogError && !catalog ? (
        <ErrorState
          title="Could not load live NBA streams"
          error={catalogError}
          onRetry={() => loadCatalog({ force: true })}
        />
      ) : null}

      {settings?.configured && catalogLoading && !catalog ? (
        <div className="watch-loading">
          <Skeleton className="watch-skeleton-player" />
          <LoadingLabel>Checking live NBA streams…</LoadingLabel>
        </div>
      ) : null}

      {settings?.configured && catalog && !games.length ? (
        <section className="watch-empty-card" role="status">
          <Tv size={28} aria-hidden="true" />
          <h2>No live NBA games right now</h2>
          <p>
            {catalog.filteredOutCount > 0
              ? `No NBA matchups are live at the moment (${catalog.filteredOutCount} non-NBA channels and events hidden).`
              : 'Check back closer to tip-off or refresh the feed.'}
          </p>
          <button
            type="button"
            className="button button--primary button--small"
            onClick={() => loadCatalog({ force: true })}
          >
            <RefreshCw size={13} /> Refresh feed
          </button>
        </section>
      ) : null}

      {settings?.configured && catalog && games.length > 0 && multiviewMode ? (
        <div className="watch-multiview-layout">
          <MultiviewGrid
            games={quadGames}
            allGames={games}
            activeAudioId={activeAudioId}
            onSelectAudio={setActiveAudioId}
            onAddGame={handleToggleQuadGame}
            onRemoveGame={handleToggleQuadGame}
            onExpandGame={handleExpandGame}
            onExitMultiview={() => setMultiviewMode(false)}
          />
          <section className="watch-multiview-picker" aria-label="Select games for multiview">
            <div className="watch-rail-head">
              <h3>Choose up to {MAX_MULTIVIEW} games ({quadIds.length}/{MAX_MULTIVIEW})</h3>
              {catalog.filteredOutCount > 0 ? (
                <span>{catalog.filteredOutCount} non-NBA hidden</span>
              ) : null}
            </div>
            <div className="watch-multiview-cards">
              {games.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  active={false}
                  quadSlot={quadIds.indexOf(game.id) + 1}
                  multiviewMode
                  quadFull={quadIds.length >= MAX_MULTIVIEW}
                  onSelect={(next) => setSelectedGameId(next.id)}
                  onToggleQuad={handleToggleQuadGame}
                />
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {settings?.configured && catalog && games.length > 0 && !multiviewMode ? (
        <div className="watch-layout">
          <div className="watch-primary">
            <StreamPlayer
              game={activeGame}
              stream={activeStream}
              meta={selectedMeta}
              onRetry={() => activeGame && loadStreams(activeGame, true)}
              onNextFeed={handleNextFeed}
              hasNextFeed={streams.length > 1}
              onCopyUrl={handleCopyUrl}
              copied={copied}
            />

            <section className="watch-feeds-panel" aria-label="Available feeds">
              <div className="watch-feeds-head">
                <h3>Available feeds</h3>
                <span>
                  {streamsLoading
                    ? 'Loading feeds…'
                    : `${streams.length} playable${streamsData?.hiddenLockedCount ? ` · ${streamsData.hiddenLockedCount} locked hidden` : ''}`}
                </span>
              </div>

              {streamsError && !streams.length ? (
                <ErrorState
                  compact
                  title="Could not load feeds for this game"
                  error={streamsError}
                  onRetry={() => activeGame && loadStreams(activeGame, true)}
                />
              ) : null}

              {!streamsLoading && !streamsError && !streams.length ? (
                <p className="watch-feeds-empty">
                  No unlocked HLS feeds are available for this matchup right now. Try refreshing or choosing another game.
                </p>
              ) : null}

              {streams.length > 0 ? (
                <div className="watch-feed-list" role="radiogroup" aria-label="Stream feeds">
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
              ) : null}
            </section>
          </div>

          <aside className="watch-rail" aria-label="Live NBA games">
            <div className="watch-rail-head">
              <h3>Live NBA ({games.length})</h3>
              {catalog.filteredOutCount > 0 ? (
                <span>{catalog.filteredOutCount} non-NBA hidden</span>
              ) : null}
            </div>
            <div className="watch-game-list">
              {games.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  active={game.id === activeGame?.id}
                  quadSlot={0}
                  multiviewMode={false}
                  quadFull={false}
                  onSelect={(next) => setSelectedGameId(next.id)}
                  onToggleQuad={handleToggleQuadGame}
                />
              ))}
            </div>
          </aside>
        </div>
      ) : null}

      {settings?.configured && catalog ? (
        <SourceNote>
          Source: {catalog.addonName || 'Sports addon'} ({settings.maskedUrl}). Automatically
          filters to matchups with 2 NBA teams; channels, non-NBA events, locked feeds and
          external-player tips are hidden. Stream tokens are short-lived — reload if a feed expires.
        </SourceNote>
      ) : null}

      <StreamSourceDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSaved={handleSettingsSaved}
      />
    </div>
  );
}
