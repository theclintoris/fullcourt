import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, GripVertical, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { fetchGame, fetchScoreboard } from '../lib/api.js';
import { formatDecimal, formatPercent, formatSigned } from '../lib/format.js';
import {
  ALL_LEADER_CATEGORIES,
  OVERLAY_STAT_PRESETS,
  buildQuickGameLeaders,
  loadOverlayPrefs,
  saveOverlayPrefs,
} from '../lib/quick-leaders.js';
import { findMatchingNbaGame } from '../lib/video-match.js';
import { LiveDot, TeamLogo } from './ui.jsx';

const POLL_MS = 25_000;
const AUTO_HIDE_MS = 5_000;
const DRAG_MARGIN_PX = 8;
const DRAG_THRESHOLD_PX = 4;

function LeaderCell({ leader, side }) {
  if (!leader) {
    return <span className={`vso-cell vso-cell--${side} vso-empty`}>—</span>;
  }
  const title = leader.extraTies > 0 ? `${leader.allNames} (${leader.display})` : `${leader.name} (${leader.display})`;
  return (
    <span className={`vso-cell vso-cell--${side}`} title={title}>
      <strong className="vso-val">{leader.display}</strong>
      <span className="vso-name">
        {leader.shortName}
        {leader.extraTies > 0 ? <em> +{leader.extraTies}</em> : null}
      </span>
    </span>
  );
}

function OverlayBoxTable({ teamSide, view }) {
  const players = teamSide?.players || [];
  if (!players.length) {
    return <p className="vso-message">No active player lines recorded yet.</p>;
  }

  return (
    <div className="vso-box-scroll">
      <table className="vso-box-table">
        <thead>
          {view === 'advanced' ? (
            <tr>
              <th>Player</th>
              <th data-stat-tip="min">MIN</th>
              <th data-stat-tip="tsPct">TS%</th>
              <th data-stat-tip="efgPct">eFG%</th>
              <th data-stat-tip="usgPct">USG%</th>
              <th data-stat-tip="astPct">AST%</th>
              <th data-stat-tip="rebPct">REB%</th>
              <th data-stat-tip="pie">PIE</th>
              <th data-stat-tip="gmSc">GmSc</th>
              <th data-stat-tip="fpts">FPTS</th>
              <th data-stat-tip="plusMinus">+/-</th>
            </tr>
          ) : (
            <tr>
              <th>Player</th>
              <th data-stat-tip="min">MIN</th>
              <th data-stat-tip="pts">PTS</th>
              <th data-stat-tip="reb">REB</th>
              <th data-stat-tip="ast">AST</th>
              <th data-stat-tip="stl">STL</th>
              <th data-stat-tip="blk">BLK</th>
              <th data-stat-tip="tov">TO</th>
              <th data-stat-tip="fg">FG</th>
              <th data-stat-tip="tpm">3PT</th>
              <th data-stat-tip="ft">FT</th>
              <th data-stat-tip="pf">PF</th>
              <th data-stat-tip="plusMinus">+/-</th>
            </tr>
          )}
        </thead>
        <tbody>
          {players.map((entry) => {
            const s = entry.stats;
            const pm = Number(s.plusMinus);
            const pmClass = pm > 0 ? 'is-pos' : pm < 0 ? 'is-neg' : '';
            return (
              <tr key={entry.player.id}>
                <td className="vso-box-player" title={entry.player.name}>
                  <span>{entry.shortName}</span>
                  {entry.player.starter ? <em>S</em> : null}
                </td>
                {view === 'advanced' ? (
                  <>
                    <td>{formatDecimal(s.min, 0)}</td>
                    <td>{formatPercent(entry.tsPct)}</td>
                    <td>{formatPercent(entry.efgPct)}</td>
                    <td>{formatPercent(entry.usgPct)}</td>
                    <td>{formatPercent(entry.astPct)}</td>
                    <td>{formatPercent(entry.rebPct)}</td>
                    <td>{formatDecimal(entry.pie, 1)}</td>
                    <td className="is-strong">{formatDecimal(entry.gameScore, 1)}</td>
                    <td>{formatDecimal(entry.fantasyScore, 1)}</td>
                    <td className={pmClass}>{formatSigned(s.plusMinus)}</td>
                  </>
                ) : (
                  <>
                    <td>{formatDecimal(s.min, 0)}</td>
                    <td className="is-strong">{s.pts ?? 0}</td>
                    <td>{s.reb ?? 0}</td>
                    <td>{s.ast ?? 0}</td>
                    <td>{s.stl ?? 0}</td>
                    <td>{s.blk ?? 0}</td>
                    <td>{s.tov ?? 0}</td>
                    <td>{s.fg || '0-0'}</td>
                    <td>{s.threePt || '0-0'}</td>
                    <td>{s.ft || '0-0'}</td>
                    <td>{s.pf ?? 0}</td>
                    <td className={pmClass}>{formatSigned(s.plusMinus)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function VideoStatsOverlay({
  videoGame,
  initialGame = null,
  open,
  onToggle,
  onClose,
  compact = false,
  hideClosedToggle = false,
  enableShortcut = false,
}) {
  const [prefs, setPrefs] = useState(() => loadOverlayPrefs());
  const [customizing, setCustomizing] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [localPos, setLocalPos] = useState(null);
  const [coords, setCoords] = useState(null);
  const panelRef = useRef(null);
  const dragStateRef = useRef(null);
  const suppressClickRef = useRef(false);
  const hideTimerRef = useRef(null);
  const hoveringRef = useRef(false);
  const controlsHiddenRef = useRef(false);
  const [gameData, setGameData] = useState(initialGame?.players?.length ? initialGame : null);
  const [resolvedId, setResolvedId] = useState(initialGame?.id ? String(initialGame.id) : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      if (!hoveringRef.current) {
        controlsHiddenRef.current = true;
        setControlsHidden(true);
      }
    }, AUTO_HIDE_MS);
  }, [clearHideTimer]);

  const revealControls = useCallback(() => {
    clearHideTimer();
    if (controlsHiddenRef.current) {
      controlsHiddenRef.current = false;
      setControlsHidden(false);
    }
  }, [clearHideTimer]);

  useEffect(() => {
    if (!open) {
      hoveringRef.current = false;
      clearHideTimer();
      controlsHiddenRef.current = false;
      setControlsHidden(false);
      return undefined;
    }
    controlsHiddenRef.current = false;
    setControlsHidden(false);
    scheduleHide();
    return clearHideTimer;
  }, [open, scheduleHide, clearHideTimer]);

  const updatePrefs = useCallback((patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveOverlayPrefs(next);
      return next;
    });
  }, []);

  const toggleStatKey = (key) => {
    setPrefs((prev) => {
      const exists = prev.statKeys.includes(key);
      if (exists && prev.statKeys.length <= 1) return prev;
      const nextKeys = exists
        ? prev.statKeys.filter((k) => k !== key)
        : ALL_LEADER_CATEGORIES.map((c) => c.key).filter((k) => k === key || prev.statKeys.includes(k));
      const next = { ...prev, statKeys: nextKeys };
      saveOverlayPrefs(next);
      return next;
    });
  };

  useEffect(() => {
    if (initialGame?.id) {
      setResolvedId(String(initialGame.id));
      if (initialGame.players?.length) setGameData(initialGame);
    } else {
      setResolvedId(null);
      setGameData(null);
    }
    setError('');
  }, [initialGame?.id, initialGame?.players?.length, videoGame?.id]);

  useEffect(() => {
    if (initialGame?.players?.length && String(initialGame.id) === resolvedId) {
      setGameData(initialGame);
    }
  }, [initialGame, resolvedId]);

  useEffect(() => {
    if (!enableShortcut) return undefined;
    const onKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
      if (event.key === 's' || event.key === 'S') {
        event.preventDefault();
        onToggle?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableShortcut, onToggle]);

  const refreshStats = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      let targetId = resolvedId;
      if (!targetId && videoGame) {
        const { data: board } = await fetchScoreboard(null);
        const match = findMatchingNbaGame(board?.games || [], videoGame);
        if (!match?.id) {
          setGameData(null);
          setError('No matching NBA box score found for this matchup today.');
          return;
        }
        targetId = String(match.id);
        setResolvedId(targetId);
      }
      if (!targetId) {
        setError('Game ID unavailable.');
        return;
      }
      const { data } = await fetchGame(targetId);
      if (data) setGameData(data);
    } catch (err) {
      if (!silent) setError(err?.message || 'Live stats unavailable right now.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [resolvedId, videoGame]);

  const externallyManaged = Boolean(initialGame?.id);

  useEffect(() => {
    if (!open) return undefined;
    if (!gameData?.players?.length) refreshStats({ silent: false });
    // In split-screen, GameDetail (useGame) already polls the same game every 12s.
    if (externallyManaged || gameData?.status?.state === 'post') return undefined;

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshStats({ silent: true });
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [open, externallyManaged, gameData?.players?.length, gameData?.status?.state, refreshStats]);

  const overlay = useMemo(
    () => buildQuickGameLeaders(gameData, prefs.statKeys),
    [gameData, prefs.statKeys],
  );

  const handleStop = (event) => {
    event.stopPropagation();
  };

  const handleMouseEnter = () => {
    hoveringRef.current = true;
    revealControls();
  };

  const handleMouseLeave = () => {
    hoveringRef.current = false;
    scheduleHide();
  };

  const activePos = compact ? localPos : prefs.position;

  const computeCoords = useCallback((relPos) => {
    const panel = panelRef.current;
    const stage = panel?.offsetParent;
    if (!relPos || !panel || !stage) return null;
    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;
    const panelW = panel.offsetWidth;
    const panelH = panel.offsetHeight;
    const maxX = Math.max(DRAG_MARGIN_PX, stageW - panelW - DRAG_MARGIN_PX);
    const maxY = Math.max(DRAG_MARGIN_PX, stageH - panelH - DRAG_MARGIN_PX);
    const spanX = Math.max(0, maxX - DRAG_MARGIN_PX);
    const spanY = Math.max(0, maxY - DRAG_MARGIN_PX);
    return {
      left: Math.round(DRAG_MARGIN_PX + spanX * Math.min(1, Math.max(0, relPos.rx))),
      top: Math.round(DRAG_MARGIN_PX + spanY * Math.min(1, Math.max(0, relPos.ry))),
    };
  }, []);

  useLayoutEffect(() => {
    if (!open || dragging) return;
    if (!activePos) {
      setCoords(null);
      return;
    }
    setCoords(computeCoords(activePos));
  }, [open, dragging, activePos, prefs.mode, customizing, controlsHidden, computeCoords]);

  useEffect(() => {
    if (!open || !activePos) return undefined;
    const panel = panelRef.current;
    const stage = panel?.offsetParent;
    let rafId = null;
    const sync = () => {
      if (dragStateRef.current || rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (dragStateRef.current) return;
        const next = computeCoords(activePos);
        setCoords((prev) => (prev && next && prev.left === next.left && prev.top === next.top ? prev : next));
      });
    };
    let observer = null;
    if (stage && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(sync);
      observer.observe(stage);
      if (panel) observer.observe(panel);
    }
    window.addEventListener('resize', sync);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', sync);
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, [open, activePos, computeCoords]);

  const handleDragStart = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button, input, select, textarea, a, .vso-box-scroll')) return;
    const panel = panelRef.current;
    const stage = panel?.offsetParent;
    if (!panel || !stage) return;

    const panelRect = panel.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const startLeft = panelRect.left - stageRect.left;
    const startTop = panelRect.top - stageRect.top;

    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft,
      startTop,
      moved: false,
      lastLeft: startLeft,
      lastTop: startTop,
      rafId: null,
    };
    revealControls();

    const applyDragTransform = () => {
      const state = dragStateRef.current;
      if (!state) return;
      state.rafId = null;
      const tx = state.lastLeft - state.startLeft;
      const ty = state.lastTop - state.startTop;
      panel.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    };

    const onMove = (moveEvent) => {
      const state = dragStateRef.current;
      if (!state || moveEvent.pointerId !== state.pointerId) return;
      const dx = moveEvent.clientX - state.startX;
      const dy = moveEvent.clientY - state.startY;
      if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!state.moved) {
        state.moved = true;
        setDragging(true);
      }
      const maxX = Math.max(DRAG_MARGIN_PX, stage.clientWidth - panel.offsetWidth - DRAG_MARGIN_PX);
      const maxY = Math.max(DRAG_MARGIN_PX, stage.clientHeight - panel.offsetHeight - DRAG_MARGIN_PX);
      state.lastLeft = Math.round(Math.min(maxX, Math.max(DRAG_MARGIN_PX, state.startLeft + dx)));
      state.lastTop = Math.round(Math.min(maxY, Math.max(DRAG_MARGIN_PX, state.startTop + dy)));
      if (state.rafId === null) {
        state.rafId = window.requestAnimationFrame(applyDragTransform);
      }
    };

    const onEnd = (endEvent) => {
      const state = dragStateRef.current;
      if (!state || endEvent.pointerId !== state.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (state.rafId !== null) window.cancelAnimationFrame(state.rafId);
      panel.style.transform = '';
      dragStateRef.current = null;
      setDragging(false);

      if (state.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        setCoords({ left: state.lastLeft, top: state.lastTop });
        const spanX = Math.max(0, stage.clientWidth - panel.offsetWidth - DRAG_MARGIN_PX * 2);
        const spanY = Math.max(0, stage.clientHeight - panel.offsetHeight - DRAG_MARGIN_PX * 2);
        const relPos = {
          rx: spanX > 0 ? Math.min(1, Math.max(0, (state.lastLeft - DRAG_MARGIN_PX) / spanX)) : 0,
          ry: spanY > 0 ? Math.min(1, Math.max(0, (state.lastTop - DRAG_MARGIN_PX) / spanY)) : 0,
        };
        if (compact) setLocalPos(relPos);
        else updatePrefs({ position: relPos });
      }
      if (!hoveringRef.current) scheduleHide();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const handleResetPosition = (event) => {
    event.stopPropagation();
    if (compact) setLocalPos(null);
    else updatePrefs({ position: null });
    setCoords(null);
  };

  const handleTouchReveal = (event) => {
    event.stopPropagation();
    if (suppressClickRef.current) return;
    revealControls();
    if (!hoveringRef.current) scheduleHide();
  };

  if (!open) {
    if (compact || hideClosedToggle) return null;
    return (
      <button
        type="button"
        className="vso-stage-toggle vso-stage-toggle--solo"
        onClick={(event) => { event.stopPropagation(); onToggle?.(); }}
        title="Show quick stats overlay (S)"
        aria-label="Show quick stats overlay"
      >
        <BarChart3 size={13} aria-hidden="true" />
        <span>Stats</span>
      </button>
    );
  }

  const isBoxMode = !compact && prefs.mode === 'boxscore';
  const activeBoxTeam = prefs.boxTeam === 'home' ? overlay?.home : overlay?.away;

  const positionStyle = coords
    ? { left: `${coords.left}px`, top: `${coords.top}px`, right: 'auto' }
    : {};

  return (
    <aside
      ref={panelRef}
      className={`vso-panel ${compact ? 'vso-panel--compact' : ''} ${isBoxMode ? 'vso-panel--box' : ''} ${controlsHidden ? 'is-controls-hidden' : ''} ${dragging ? 'is-dragging' : ''}`}
      style={{ '--vso-alpha': prefs.opacity, ...positionStyle }}
      aria-label="Live game quick stats overlay"
      onPointerDown={handleDragStart}
      onMouseEnter={handleMouseEnter}
      onMouseMove={revealControls}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleMouseEnter}
      onBlurCapture={handleMouseLeave}
      onClick={handleTouchReveal}
      onDoubleClick={handleStop}
    >
      <header className="vso-head vso-drag-handle" title="Drag to move · Double-click to reset position" onDoubleClick={handleResetPosition}>
        <GripVertical size={compact ? 11 : 13} className="vso-grip" aria-hidden="true" />
        <div className="vso-matchup">
          {overlay ? (
            <>
              <span className="vso-team">
                <TeamLogo team={overlay.away} size={compact ? 14 : 17} />
                <strong>{overlay.away.abbreviation}</strong>
                {overlay.away.score != null ? <em>{overlay.away.score}</em> : null}
              </span>
              <span className="vso-status">
                {overlay.state === 'in' ? <LiveDot /> : null}
                <span>{overlay.status || (overlay.state === 'post' ? 'FINAL' : 'LIVE')}</span>
              </span>
              <span className="vso-team vso-team--home">
                {overlay.home.score != null ? <em>{overlay.home.score}</em> : null}
                <strong>{overlay.home.abbreviation}</strong>
                <TeamLogo team={overlay.home} size={compact ? 14 : 17} />
              </span>
            </>
          ) : (
            <span className="vso-title">
              <BarChart3 size={13} aria-hidden="true" /> Quick Stats
            </span>
          )}
        </div>
        <div className="vso-actions">
          <button
            type="button"
            className={customizing ? 'is-on' : ''}
            onClick={() => setCustomizing((val) => !val)}
            title="Customize stats & transparency"
            aria-label="Customize overlay stats"
            aria-pressed={customizing}
          >
            <SlidersHorizontal size={compact ? 11 : 12} />
          </button>
          <button
            type="button"
            onClick={() => refreshStats({ silent: false })}
            disabled={loading}
            title="Refresh live stats"
            aria-label="Refresh quick stats"
          >
            <RefreshCw size={compact ? 11 : 12} className={loading ? 'is-spinning' : ''} />
          </button>
          <button
            type="button"
            onClick={() => onClose?.()}
            title="Hide quick stats (S)"
            aria-label="Close quick stats overlay"
          >
            <X size={compact ? 12 : 13} />
          </button>
        </div>
      </header>

      {!compact ? (
        <div className="vso-mode-bar">
          <div className="vso-mode-tabs" role="tablist" aria-label="Overlay view">
            <button
              type="button"
              role="tab"
              aria-selected={prefs.mode === 'leaders'}
              className={prefs.mode === 'leaders' ? 'is-active' : ''}
              onClick={() => updatePrefs({ mode: 'leaders' })}
            >
              Leaders
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={prefs.mode === 'boxscore'}
              className={prefs.mode === 'boxscore' ? 'is-active' : ''}
              onClick={() => updatePrefs({ mode: 'boxscore' })}
            >
              Box score
            </button>
          </div>
          {isBoxMode && overlay ? (
            <div className="vso-box-controls">
              <div className="vso-mini-tabs">
                <button
                  type="button"
                  className={prefs.boxTeam === 'away' ? 'is-active' : ''}
                  onClick={() => updatePrefs({ boxTeam: 'away' })}
                >
                  {overlay.away.abbreviation}
                </button>
                <button
                  type="button"
                  className={prefs.boxTeam === 'home' ? 'is-active' : ''}
                  onClick={() => updatePrefs({ boxTeam: 'home' })}
                >
                  {overlay.home.abbreviation}
                </button>
              </div>
              <div className="vso-mini-tabs">
                <button
                  type="button"
                  className={prefs.boxView === 'traditional' ? 'is-active' : ''}
                  onClick={() => updatePrefs({ boxView: 'traditional' })}
                >
                  Trad
                </button>
                <button
                  type="button"
                  className={prefs.boxView === 'advanced' ? 'is-active' : ''}
                  onClick={() => updatePrefs({ boxView: 'advanced' })}
                >
                  Adv
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {customizing ? (
        <div className="vso-customize">
          <div className="vso-opacity-row">
            <span>Opacity</span>
            <input
              type="range"
              min="28"
              max="92"
              step="2"
              value={Math.round(prefs.opacity * 100)}
              onChange={(event) => updatePrefs({ opacity: Number(event.target.value) / 100 })}
              aria-label="Overlay opacity"
            />
            <em>{Math.round(prefs.opacity * 100)}%</em>
          </div>
          <div className="vso-preset-row">
            {OVERLAY_STAT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => updatePrefs({ statKeys: preset.keys })}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="vso-stat-toggles">
            {ALL_LEADER_CATEGORIES.map((cat) => {
              const checked = prefs.statKeys.includes(cat.key);
              return (
                <button
                  key={cat.key}
                  type="button"
                  className={`vso-chip-toggle ${checked ? 'is-on' : ''}`}
                  aria-pressed={checked}
                  onClick={() => toggleStatKey(cat.key)}
                  title={cat.name}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {loading && !overlay ? (
        <p className="vso-message">Loading live box score…</p>
      ) : null}

      {!loading && error && !overlay ? (
        <p className="vso-message">{error}</p>
      ) : null}

      {overlay && !overlay.hasAnyStat ? (
        <p className="vso-message">Waiting for tip-off stats…</p>
      ) : null}

      {overlay && overlay.hasAnyStat && !isBoxMode ? (
        <div className="vso-grid" role="table" aria-label="Team leaders">
          {overlay.rows.map((row) => (
            <div className="vso-row" role="row" key={row.key}>
              <LeaderCell leader={row.away} side="away" />
              <span className="vso-cat" role="columnheader" data-stat-tip={row.key}>
                {row.label}
              </span>
              <LeaderCell leader={row.home} side="home" />
            </div>
          ))}
        </div>
      ) : null}

      {overlay && overlay.hasAnyStat && isBoxMode ? (
        <OverlayBoxTable teamSide={activeBoxTeam} view={prefs.boxView} />
      ) : null}
    </aside>
  );
}
