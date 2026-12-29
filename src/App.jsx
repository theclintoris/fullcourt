import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import DailyLeaders from './components/DailyLeaders.jsx';
import EraLab from './components/EraLab.jsx';
import GameCenter from './components/GameCenter.jsx';
import GameAlerts from './components/GameAlerts.jsx';
import GameDetail from './components/GameDetail.jsx';
import PlayerDrawer from './components/PlayerDrawer.jsx';
import RecordsBook from './components/RecordsBook.jsx';
import Sidebar from './components/Sidebar.jsx';
import Standings from './components/Standings.jsx';
import StatsHub from './components/StatsHub.jsx';
import StatTooltip from './components/StatTooltip.jsx';
import TitleBar from './components/TitleBar.jsx';
import TopNav from './components/TopNav.jsx';
import { LoadingLabel } from './components/ui.jsx';
import PlayerProfile, { PlayerProfileContext } from './components/PlayerProfile.jsx';
import { useGame, useScoreboard } from './hooks/useNbaData.js';
import { nbaTodayKey } from './lib/format.js';
import { currentSeasonYear } from './lib/season.js';

const ComparePlayers = lazy(() => import('./components/ComparePlayers.jsx'));
const FAVORITES_SETUP_KEY = 'fullcourt.favoriteTeamsSetupComplete';
const NbaCup = lazy(() => import('./components/NbaCup.jsx'));
const NbaHistory = lazy(() => import('./components/NbaHistory.jsx'));
const StatisticalOutliers = lazy(() => import('./components/StatisticalOutliers.jsx'));
const WatchLive = lazy(() => import('./components/WatchLive.jsx'));

const SECTION_LABELS = {
  games: 'NBA GAME CENTER',
  watch: 'LIVE VIDEO',
  daily: 'DAILY LEADERS',
  stats: 'LEAGUE STATS',
  standings: 'STANDINGS',
  cup: 'NBA CUP',
  history: 'NBA HISTORY',
  records: 'RECORD BOOK',
  compare: 'COMPARE PLAYERS',
  outliers: 'STATISTICAL OUTLIERS',
  era: 'ERA LAB',
};

const PAGE_ARIA = {
  games: 'NBA scores and games',
  watch: 'Live NBA video streams',
  daily: 'NBA daily stat leaders',
  stats: 'NBA team and player stats',
  standings: 'NBA standings',
  cup: 'NBA Cup',
  history: 'NBA history',
  records: 'NBA record book',
  compare: 'Compare NBA players',
  outliers: 'NBA statistical outliers',
  era: 'NBA era comparison lab',
};

export default function App() {
  const [page, setPage] = useState('games');
  const [dateKey, setDateKey] = useState(() => nbaTodayKey());
  const [dailyDate, setDailyDate] = useState(() => nbaTodayKey());
  const [leagueSeason, setLeagueSeason] = useState(() => currentSeasonYear());
  const [selectedGameId, setSelectedGameId] = useState(null);
  const [watchSplitOpen, setWatchSplitOpen] = useState(false);
  const [playerId, setPlayerId] = useState(null);
  const [profilePlayer, setProfilePlayer] = useState(null);
  const [filter, setFilter] = useState('all');
  const [gameAlertsDialog, setGameAlertsDialog] = useState(null);

  useEffect(() => {
    const alerts = window.fullcourt?.gameAlerts;
    if (!alerts || localStorage.getItem(FAVORITES_SETUP_KEY)) return undefined;
    let active = true;
    alerts.settings().then((settings) => {
      if (!active) return;
      if (settings.teams.length) localStorage.setItem(FAVORITES_SETUP_KEY, '1');
      else setGameAlertsDialog((previous) => previous || { firstLaunch: true, initialSettings: settings });
    }).catch((error) => console.warn('[FullCourt] Could not check favorite teams', error));
    return () => { active = false; };
  }, []);

  const finishFavoritesSetup = () => localStorage.setItem(FAVORITES_SETUP_KEY, '1');
  const mainPanelRef = useRef(null);

  const {
    data: scoreboard,
    meta,
    loading,
    refreshing,
    error,
    refresh,
  } = useScoreboard(dateKey);

  const {
    data: game,
    meta: gameMeta,
    loading: gameLoading,
    refreshing: gameRefreshing,
    error: gameError,
    refresh: refreshGame,
  } = useGame(selectedGameId);

  const previewGame = useMemo(() => {
    if (!selectedGameId || !scoreboard?.games) return null;
    return scoreboard.games.find((entry) => String(entry.id) === String(selectedGameId)) || null;
  }, [scoreboard, selectedGameId]);

  const liveCount = useMemo(
    () => (scoreboard?.games || []).filter((entry) => entry.status?.state === 'in').length,
    [scoreboard],
  );

  const seasonYear = game?.seasonYear || previewGame?.seasonYear || scoreboard?.seasonYear;
  const seasonLabel = game?.seasonLabel || previewGame?.seasonLabel || scoreboard?.seasonLabel;

  const handleDateChange = (nextDate) => {
    if (!nextDate || nextDate === dateKey) return;
    setDateKey(nextDate);
    setSelectedGameId(null);
    setWatchSplitOpen(false);
    setPlayerId(null);
  };

  const handleHome = () => {
    setPage('games');
    setDateKey(nbaTodayKey());
    setSelectedGameId(null);
    setWatchSplitOpen(false);
    setPlayerId(null);
    setFilter('all');
  };

  const handleNavigate = (nextPage) => {
    setPlayerId(null);
    setSelectedGameId(null);
    setWatchSplitOpen(false);
    setPage(nextPage);
  };

  const handleOpenGame = (gameId) => {
    setPage('games');
    setSelectedGameId(String(gameId));
    setWatchSplitOpen(false);
    setPlayerId(null);
  };

  const handleDailyGame = (gameId) => {
    setDateKey(dailyDate);
    setPage('games');
    setSelectedGameId(String(gameId));
    setWatchSplitOpen(false);
    setPlayerId(null);
  };

  const handleBack = () => {
    setSelectedGameId(null);
    setWatchSplitOpen(false);
    setPlayerId(null);
    refresh();
  };

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (playerId) {
        setPlayerId(null);
        return;
      }
      if (selectedGameId) setSelectedGameId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerId, selectedGameId]);

  useEffect(() => {
    if (!selectedGameId) setPlayerId(null);
  }, [selectedGameId]);

  useEffect(() => {
    if (!mainPanelRef.current) return;
    mainPanelRef.current.scrollTop = 0;
  }, [page, selectedGameId]);

  const renderPage = () => {
    if (page === 'watch') {
      return (
        <Suspense fallback={<LoadingLabel>Loading live NBA video…</LoadingLabel>}>
          <WatchLive />
        </Suspense>
      );
    }
    if (page === 'daily') {
      return (
        <DailyLeaders
          dateKey={dailyDate}
          onDateChange={setDailyDate}
          onOpenGame={handleDailyGame}
        />
      );
    }
    if (page === 'stats') {
      return <StatsHub seasonYear={leagueSeason} onSeasonChange={setLeagueSeason} />;
    }
    if (page === 'standings') {
      return <Standings seasonYear={leagueSeason} onSeasonChange={setLeagueSeason} />;
    }
    if (page === 'records') return <RecordsBook />;
    if (page === 'cup' || page === 'history') {
      return (
        <Suspense fallback={<LoadingLabel>Loading {PAGE_ARIA[page]}…</LoadingLabel>}>
          {page === 'cup' ? <NbaCup /> : <NbaHistory />}
        </Suspense>
      );
    }
    if (page === 'compare') {
      return (
        <Suspense fallback={<LoadingLabel>Loading player comparison…</LoadingLabel>}>
          <ComparePlayers />
        </Suspense>
      );
    }
    if (page === 'outliers') {
      return (
        <Suspense fallback={<LoadingLabel>Loading game performances…</LoadingLabel>}>
          <StatisticalOutliers />
        </Suspense>
      );
    }
    if (page === 'era') return <EraLab />;
    if (selectedGameId) {
      return (
        <GameDetail
          key={selectedGameId}
          gameId={selectedGameId}
          previewGame={previewGame}
          game={game}
          meta={gameMeta}
          loading={gameLoading}
          refreshing={gameRefreshing}
          error={gameError}
          onRefresh={refreshGame}
          onBack={handleBack}
          onOpenPlayer={(id) => setProfilePlayer({ espnId: String(id) })}
          onWatchSplitChange={setWatchSplitOpen}
          onOpenWatchTab={() => handleNavigate('watch')}
        />
      );
    }
    return (
      <GameCenter
        dateKey={dateKey}
        scoreboard={scoreboard}
        loading={loading}
        error={error}
        meta={meta}
        refreshing={refreshing}
        onRefresh={refresh}
        onOpenGame={handleOpenGame}
        filter={filter}
        onFilterChange={setFilter}
        onGoToday={() => handleDateChange(nbaTodayKey())}
        onDateChange={handleDateChange}
      />
    );
  };

  return (
    <PlayerProfileContext.Provider value={setProfilePlayer}>
    <div
      className={[
        'app-shell',
        page !== 'games' ? 'app-shell--league' : '',
        selectedGameId ? 'app-shell--detail' : '',
        selectedGameId && watchSplitOpen ? 'app-shell--split-watch' : '',
        playerId ? 'app-shell--drawer-open' : '',
      ].filter(Boolean).join(' ')}
    >
      <TitleBar
        liveCount={liveCount}
        seasonLabel={seasonLabel}
        sectionLabel={SECTION_LABELS[page]}
        onHome={handleHome}
        onOpenGameAlerts={() => setGameAlertsDialog({})}
      />
      <TopNav page={page} onNavigate={handleNavigate} liveCount={liveCount} />
      {gameAlertsDialog ? (
        <GameAlerts
          {...gameAlertsDialog}
          onSave={finishFavoritesSetup}
          onClose={() => {
            finishFavoritesSetup();
            setGameAlertsDialog(null);
          }}
        />
      ) : null}

      <div className={`app-body ${page !== 'games' ? 'app-body--league' : ''}`}>
        {page === 'games' && !(selectedGameId && watchSplitOpen) ? (
          <Sidebar
            dateKey={dateKey}
            onDateChange={handleDateChange}
            scoreboard={scoreboard}
            loading={loading}
            error={error}
            activeGameId={selectedGameId}
            onSelectGame={handleOpenGame}
            filter={filter}
            onFilterChange={setFilter}
            meta={meta}
          />
        ) : null}

        <main className="main-panel" aria-label={PAGE_ARIA[page]} ref={mainPanelRef}>
          {renderPage()}
        </main>
      </div>

      {playerId && page === 'games' ? (
        <PlayerDrawer
          playerId={playerId}
          game={game}
          previewGame={previewGame}
          seasonYear={seasonYear}
          onClose={() => setPlayerId(null)}
          onOpenPlayer={(id) => setPlayerId(String(id))}
        />
      ) : null}
      {profilePlayer ? <PlayerProfile key={profilePlayer.id || profilePlayer.espnId || profilePlayer.name}
        player={profilePlayer} onBack={() => setProfilePlayer(null)} /> : null}
      <StatTooltip />
    </div>
    </PlayerProfileContext.Provider>
  );
}
