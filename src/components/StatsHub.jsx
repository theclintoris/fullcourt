import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  Download,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Target,
  X,
} from 'lucide-react';
import {
  PLAYER_STAT_MODES,
  PLAYER_TIME_PERIODS,
  buildPlayerCsv,
  getPlayerExtras,
  getScaledPlayerLine,
  summarizeCohort,
  timePeriodLabel,
} from '../lib/player-views.js';
import {
  EMPTY_TEAM_FILTERS,
  TEAM_CONFERENCES,
  TEAM_DIVISIONS,
  TEAM_FILTER_DEFS,
  TEAM_FILTER_GROUPS,
  TEAM_STAT_MODES,
  buildTeamCsv,
  buildTeamFilterPresets,
  countActiveTeamFilters,
  filterTeams,
  getActiveTeamFilterChips,
  summarizeTeamCohort,
} from '../lib/team-filters.js';
import {
  EMPTY_PLAYER_FILTERS,
  FILTER_GROUPS,
  MIN_GP_OPTIONS,
  PLAYER_FILTER_DEFS,
  buildFilterPresets,
  countActiveStatFilters,
  filterPlayers,
  getActiveFilterChips,
  withDerivedPlayerStats,
} from '../lib/player-filters.js';
import {
  fetchPlayedWinRates,
  fetchPlayerPeriodStats,
  fetchTeamPeriodStats,
} from '../lib/api.js';
import { usePlayerStats, useTeamStats } from '../hooks/useLeagueData.js';
import { useStandings } from '../hooks/useLeagueData.js';
import { teamWinRates } from '../lib/team-win-rates.js';
import { currentSeasonYear, seasonOptions } from '../lib/season.js';
import { playerEraProfile } from '../lib/era.js';
import {
  formatDecimal,
  formatNumber,
  formatPercent,
} from '../lib/format.js';
import { LeagueHeader, SeasonSelect, SourceNote } from './LeagueChrome.jsx';
import GroupStats from './GroupStats.jsx';
import { useOpenPlayer } from './PlayerProfile.jsx';
import { ALL_TIME } from '../lib/stat-groups.js';
import {
  ErrorState,
  LoadingLabel,
  PlayerAvatar,
  SegmentedControl,
  Skeleton,
  TeamLogo,
} from './ui.jsx';

const SEASONS = seasonOptions(1950, currentSeasonYear());
const STAT_MODES = [
  { id: 'teams', label: 'Team stats' },
  { id: 'players', label: 'Player explorer' },
  { id: 'duos', label: 'Duo stats', size: 2, groupName: 'duos' },
  { id: 'trios', label: 'Trios', size: 3, groupName: 'trios' },
  { id: 'quads', label: 'Quads', size: 4, groupName: 'quads' },
  { id: 'best-five', label: 'Best 5', size: 5, groupName: 'groups of five' },
];
const ALL_TIME_OPTION = { value: ALL_TIME, label: 'All Time' };

function cellNumber(value, digits = 1) {
  return formatDecimal(value, digits);
}

function SortHeader({ column, sort, onSort }) {
  if (!column.accessor) return <th data-stat-tip={column.id}>{column.label}</th>;
  const active = sort.key === column.id;
  const ascending = active && sort.direction === 'asc';
  const Icon = active ? (ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
  const tipKey = /\/(36|100)$/.test(column.label) ? column.label : column.id;
  return (
    <th aria-sort={active ? (ascending ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        className={`stat-sort ${active ? 'stat-sort--active' : ''}`}
        onClick={() => onSort(column.id)}
        data-stat-tip={tipKey}
        aria-label={`Sort by ${column.label}`}
      >
        {column.label}
        <Icon size={11} aria-hidden="true" />
      </button>
    </th>
  );
}

function EraContext({ era, seasonLabel }) {
  if (!era) return null;
  return (
    <div className="era-context-strip">
      <span className="era-context-title">{seasonLabel} league context</span>
      <span><em>Pace</em> {cellNumber(era.pace)}</span>
      <span><em>ORtg</em> {cellNumber(era.ortg)}</span>
      <span><em>TS%</em> {formatPercent(era.tsPct)}</span>
      <span><em>3PAr</em> {formatPercent(era.threePtAr)}</span>
      <span><em>FTr</em> {formatPercent(era.ftr)}</span>
      <span className="era-context-note">Era baseline · 115.0 ORtg / 57.5 TS%</span>
    </div>
  );
}

function signedDecimal(value, digits = 1, suffix = '') {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${formatDecimal(value, digits)}${suffix}`;
}

function recordWinSort(record) {
  const match = String(record || '').trim().match(/^(\d+)\s*-\s*(\d+)$/);
  if (!match) return null;
  const w = Number.parseInt(match[1], 10);
  const l = Number.parseInt(match[2], 10);
  return w + l > 0 ? w / (w + l) : null;
}

function streakSortValue(streak) {
  const match = String(streak || '').trim().match(/^([WL])(\d+)$/i);
  if (!match) return null;
  const count = Number.parseInt(match[2], 10);
  return match[1].toUpperCase() === 'W' ? count : -count;
}

function teamColumnsForMode(mode) {
  const teamCol = {
    id: 'displayName',
    label: 'Team',
    accessor: (team) => team.displayName,
    defaultDirection: 'asc',
  };
  const recordCols = [
    teamCol,
    { id: 'wins', label: 'W', accessor: (team) => team.wins, format: (team) => formatNumber(team.wins) },
    { id: 'losses', label: 'L', accessor: (team) => team.losses, format: (team) => formatNumber(team.losses) },
    {
      id: 'winPct',
      label: 'Win%',
      accessor: (team) => team.winPct,
      format: (team) => (team.winPct != null ? formatDecimal(team.winPct * 100, 1) : '—'),
    },
  ];
  const pythCol = {
    id: 'pythWinPct',
    label: 'Pyth%',
    accessor: (team) => team.pythWinPct,
    format: (team) => formatPercent(team.pythWinPct),
    title: (team) => (team.expWins != null && team.expLosses != null ? `Expected ${team.expWins}-${team.expLosses}` : undefined),
  };
  const luckCol = {
    id: 'luck',
    label: 'Luck',
    accessor: (team) => team.luck,
    format: (team) => signedDecimal(team.luck, 1, '%'),
    highlight: true,
    title: () => 'Actual Win% minus Pythagorean expected Win%',
  };
  const diffCol = {
    id: 'diff',
    label: 'DIFF',
    accessor: (team) => team.diff,
    format: (team) => signedDecimal(team.diff),
    highlight: true,
  };
  const netCol = {
    id: 'netRtg',
    label: 'NET',
    accessor: (team) => team.netRtg,
    format: (team) => signedDecimal(team.netRtg),
    highlight: true,
  };

  if (mode === 'fourFactors') {
    return [
      ...recordCols,
      { id: 'ortg', label: 'ORtg', accessor: (team) => team.ortg, format: (team) => cellNumber(team.ortg) },
      { id: 'drtg', label: 'DRtg', accessor: (team) => team.drtg, format: (team) => cellNumber(team.drtg), invert: true },
      netCol,
      { id: 'efgPct', label: 'eFG%', accessor: (team) => team.efgPct, format: (team) => formatPercent(team.efgPct) },
      { id: 'tovPct', label: 'TOV%', accessor: (team) => team.tovPct, format: (team) => formatPercent(team.tovPct), invert: true },
      { id: 'orbPct', label: 'ORB%', accessor: (team) => team.orbPct, format: (team) => formatPercent(team.orbPct) },
      { id: 'ftr', label: 'FTr', accessor: (team) => team.ftr, format: (team) => formatPercent(team.ftr) },
      { id: 'oppEfgPct', label: 'Opp eFG%', accessor: (team) => team.oppEfgPct, format: (team) => formatPercent(team.oppEfgPct), invert: true },
      { id: 'oppTovPct', label: 'Opp TOV%', accessor: (team) => team.oppTovPct, format: (team) => formatPercent(team.oppTovPct) },
      { id: 'drbPct', label: 'DRB%', accessor: (team) => team.drbPct, format: (team) => formatPercent(team.drbPct) },
      { id: 'oppFtr', label: 'Opp FTr', accessor: (team) => team.oppFtr, format: (team) => formatPercent(team.oppFtr), invert: true },
      { id: 'oppTsPct', label: 'Opp TS%', accessor: (team) => team.oppTsPct, format: (team) => formatPercent(team.oppTsPct), invert: true },
      { id: 'oppThreePtAr', label: 'Opp 3PAr', accessor: (team) => team.oppThreePtAr, format: (team) => formatPercent(team.oppThreePtAr) },
    ];
  }

  if (mode === 'offense') {
    return [
      teamCol,
      { id: 'wins', label: 'W', accessor: (team) => team.wins, format: (team) => formatNumber(team.wins) },
      { id: 'ortg', label: 'ORtg', accessor: (team) => team.ortg, format: (team) => cellNumber(team.ortg) },
      { id: 'pace', label: 'PACE', accessor: (team) => team.pace, format: (team) => cellNumber(team.pace) },
      { id: 'ppg', label: 'PPG', accessor: (team) => team.ppg, format: (team) => cellNumber(team.ppg) },
      { id: 'fgPct', label: 'FG%', accessor: (team) => team.stats?.fgPct, format: (team) => formatPercent(team.stats?.fgPct) },
      { id: 'tpPct', label: '3P%', accessor: (team) => team.stats?.tpPct, format: (team) => formatPercent(team.stats?.tpPct) },
      { id: 'threePtAr', label: '3PAr', accessor: (team) => team.threePtAr, format: (team) => formatPercent(team.threePtAr) },
      { id: 'twoPtPct', label: '2P%', accessor: (team) => team.stats?.twoPtPct, format: (team) => formatPercent(team.stats?.twoPtPct) },
      { id: 'ftPct', label: 'FT%', accessor: (team) => team.stats?.ftPct, format: (team) => formatPercent(team.stats?.ftPct) },
      { id: 'ftr', label: 'FTr', accessor: (team) => team.ftr, format: (team) => formatPercent(team.ftr) },
      { id: 'efgPct', label: 'eFG%', accessor: (team) => team.efgPct, format: (team) => formatPercent(team.efgPct) },
      { id: 'tsPct', label: 'TS%', accessor: (team) => team.tsPct, format: (team) => formatPercent(team.tsPct) },
      { id: 'ast', label: 'AST', accessor: (team) => team.stats?.ast, format: (team) => cellNumber(team.stats?.ast) },
      { id: 'astPct', label: 'AST%', accessor: (team) => team.astPct, format: (team) => formatPercent(team.astPct) },
      { id: 'tov', label: 'TOV', accessor: (team) => team.stats?.tov, format: (team) => cellNumber(team.stats?.tov), invert: true },
      { id: 'tovPct', label: 'TOV%', accessor: (team) => team.tovPct, format: (team) => formatPercent(team.tovPct), invert: true },
      { id: 'astToRatio', label: 'AST/TO', accessor: (team) => team.astToRatio, format: (team) => cellNumber(team.astToRatio, 2) },
      { id: 'oreb', label: 'ORB', accessor: (team) => team.stats?.oreb, format: (team) => cellNumber(team.stats?.oreb) },
      { id: 'orbPct', label: 'ORB%', accessor: (team) => team.orbPct, format: (team) => formatPercent(team.orbPct) },
      { id: 'ptsPerShot', label: 'PTS/FGA', accessor: (team) => team.ptsPerShot, format: (team) => cellNumber(team.ptsPerShot, 2) },
    ];
  }

  if (mode === 'defense') {
    return [
      teamCol,
      { id: 'wins', label: 'W', accessor: (team) => team.wins, format: (team) => formatNumber(team.wins) },
      { id: 'drtg', label: 'DRtg', accessor: (team) => team.drtg, format: (team) => cellNumber(team.drtg), invert: true },
      { id: 'oppPpg', label: 'OPP', accessor: (team) => team.oppPpg, format: (team) => cellNumber(team.oppPpg), invert: true },
      { id: 'oppFgPct', label: 'Opp FG%', accessor: (team) => team.oppStats?.fgPct, format: (team) => formatPercent(team.oppStats?.fgPct), invert: true },
      { id: 'oppTpPct', label: 'Opp 3P%', accessor: (team) => team.oppStats?.tpPct, format: (team) => formatPercent(team.oppStats?.tpPct), invert: true },
      { id: 'oppThreePtAr', label: 'Opp 3PAr', accessor: (team) => team.oppThreePtAr, format: (team) => formatPercent(team.oppThreePtAr) },
      { id: 'oppEfgPct', label: 'Opp eFG%', accessor: (team) => team.oppEfgPct, format: (team) => formatPercent(team.oppEfgPct), invert: true },
      { id: 'oppTsPct', label: 'Opp TS%', accessor: (team) => team.oppTsPct, format: (team) => formatPercent(team.oppTsPct), invert: true },
      { id: 'oppFtr', label: 'Opp FTr', accessor: (team) => team.oppFtr, format: (team) => formatPercent(team.oppFtr), invert: true },
      { id: 'oppTov', label: 'Opp TOV', accessor: (team) => team.oppStats?.tov, format: (team) => cellNumber(team.oppStats?.tov) },
      { id: 'oppTovPct', label: 'Opp TOV%', accessor: (team) => team.oppTovPct, format: (team) => formatPercent(team.oppTovPct) },
      { id: 'dreb', label: 'DRB', accessor: (team) => team.stats?.dreb, format: (team) => cellNumber(team.stats?.dreb) },
      { id: 'drbPct', label: 'DRB%', accessor: (team) => team.drbPct, format: (team) => formatPercent(team.drbPct) },
      { id: 'rebDiff', label: 'REB+/-', accessor: (team) => team.rebDiff, format: (team) => signedDecimal(team.rebDiff), highlight: true },
      { id: 'tovDiff', label: 'TOV+/-', accessor: (team) => team.tovDiff, format: (team) => signedDecimal(team.tovDiff), highlight: true },
      { id: 'stl', label: 'STL', accessor: (team) => team.stats?.stl, format: (team) => cellNumber(team.stats?.stl) },
      { id: 'stlPct', label: 'STL%', accessor: (team) => team.stlPct, format: (team) => formatPercent(team.stlPct) },
      { id: 'blk', label: 'BLK', accessor: (team) => team.stats?.blk, format: (team) => cellNumber(team.stats?.blk) },
      { id: 'blkPct', label: 'BLK%', accessor: (team) => team.blkPct, format: (team) => formatPercent(team.blkPct) },
      { id: 'stocks', label: 'STK', accessor: (team) => team.stocks, format: (team) => cellNumber(team.stocks) },
    ];
  }

  if (mode === 'shooting') {
    return [
      teamCol,
      { id: 'fgm', label: 'FGM', accessor: (team) => team.stats?.fgm, format: (team) => cellNumber(team.stats?.fgm) },
      { id: 'fga', label: 'FGA', accessor: (team) => team.stats?.fga, format: (team) => cellNumber(team.stats?.fga) },
      { id: 'fgPct', label: 'FG%', accessor: (team) => team.stats?.fgPct, format: (team) => formatPercent(team.stats?.fgPct) },
      { id: 'twoPm', label: '2PM', accessor: (team) => team.stats?.twoPm, format: (team) => cellNumber(team.stats?.twoPm) },
      { id: 'twoPa', label: '2PA', accessor: (team) => team.stats?.twoPa, format: (team) => cellNumber(team.stats?.twoPa) },
      { id: 'twoPtPct', label: '2P%', accessor: (team) => team.stats?.twoPtPct, format: (team) => formatPercent(team.stats?.twoPtPct) },
      { id: 'tpm', label: '3PM', accessor: (team) => team.stats?.tpm, format: (team) => cellNumber(team.stats?.tpm) },
      { id: 'tpa', label: '3PA', accessor: (team) => team.stats?.tpa, format: (team) => cellNumber(team.stats?.tpa) },
      { id: 'tpPct', label: '3P%', accessor: (team) => team.stats?.tpPct, format: (team) => formatPercent(team.stats?.tpPct) },
      { id: 'threePtAr', label: '3PAr', accessor: (team) => team.threePtAr, format: (team) => formatPercent(team.threePtAr) },
      { id: 'ftm', label: 'FTM', accessor: (team) => team.stats?.ftm, format: (team) => cellNumber(team.stats?.ftm) },
      { id: 'fta', label: 'FTA', accessor: (team) => team.stats?.fta, format: (team) => cellNumber(team.stats?.fta) },
      { id: 'ftPct', label: 'FT%', accessor: (team) => team.stats?.ftPct, format: (team) => formatPercent(team.stats?.ftPct) },
      { id: 'ftr', label: 'FTr', accessor: (team) => team.ftr, format: (team) => formatPercent(team.ftr) },
      { id: 'efgPct', label: 'eFG%', accessor: (team) => team.efgPct, format: (team) => formatPercent(team.efgPct) },
      { id: 'tsPct', label: 'TS%', accessor: (team) => team.tsPct, format: (team) => formatPercent(team.tsPct) },
      { id: 'ptsPerShot', label: 'PTS/FGA', accessor: (team) => team.ptsPerShot, format: (team) => cellNumber(team.ptsPerShot, 2) },
    ];
  }

  if (mode === 'splits') {
    return [
      ...recordCols,
      { id: 'confName', label: 'Conf', defaultDirection: 'asc', accessor: (team) => team.confName || '', format: (team) => team.confName || '—' },
      { id: 'divisionName', label: 'Division', defaultDirection: 'asc', accessor: (team) => team.divisionName || '', format: (team) => team.divisionName || '—' },
      { id: 'homeWinPct', label: 'Home', accessor: (team) => team.homeWinPct, format: (team) => team.home || '—' },
      { id: 'roadWinPct', label: 'Road', accessor: (team) => team.roadWinPct, format: (team) => team.road || '—' },
      { id: 'conferenceRecord', label: 'vs Conf', accessor: (team) => recordWinSort(team.conferenceRecord), format: (team) => team.conferenceRecord || '—' },
      { id: 'divisionRecord', label: 'vs Div', accessor: (team) => recordWinSort(team.divisionRecord), format: (team) => team.divisionRecord || '—' },
      { id: 'lastTenWinPct', label: 'Last 10', accessor: (team) => team.lastTenWinPct, format: (team) => team.lastTen || '—' },
      { id: 'streak', label: 'Streak', accessor: (team) => streakSortValue(team.streak), format: (team) => team.streak || '—' },
      { id: 'ppg', label: 'PPG', accessor: (team) => team.ppg, format: (team) => cellNumber(team.ppg) },
      { id: 'oppPpg', label: 'OPP', accessor: (team) => team.oppPpg, format: (team) => cellNumber(team.oppPpg), invert: true },
      diffCol,
      pythCol,
      luckCol,
    ];
  }

  return [
    ...recordCols,
    { id: 'ppg', label: 'PPG', accessor: (team) => team.ppg, format: (team) => cellNumber(team.ppg) },
    { id: 'oppPpg', label: 'OPP', accessor: (team) => team.oppPpg, format: (team) => cellNumber(team.oppPpg), invert: true },
    diffCol,
    { id: 'ortg', label: 'ORtg', accessor: (team) => team.ortg, format: (team) => cellNumber(team.ortg) },
    { id: 'drtg', label: 'DRtg', accessor: (team) => team.drtg, format: (team) => cellNumber(team.drtg), invert: true },
    netCol,
    { id: 'pace', label: 'PACE', accessor: (team) => team.pace, format: (team) => cellNumber(team.pace) },
    pythCol,
    luckCol,
    { id: 'tsPct', label: 'TS%', accessor: (team) => team.tsPct, format: (team) => formatPercent(team.tsPct) },
    { id: 'efgPct', label: 'eFG%', accessor: (team) => team.efgPct, format: (team) => formatPercent(team.efgPct) },
    { id: 'threePtAr', label: '3PAr', accessor: (team) => team.threePtAr, format: (team) => formatPercent(team.threePtAr) },
    { id: 'ftr', label: 'FTr', accessor: (team) => team.ftr, format: (team) => formatPercent(team.ftr) },
    { id: 'reb', label: 'REB', accessor: (team) => team.stats?.reb, format: (team) => cellNumber(team.stats?.reb) },
    { id: 'ast', label: 'AST', accessor: (team) => team.stats?.ast, format: (team) => cellNumber(team.stats?.ast) },
    { id: 'tov', label: 'TOV', accessor: (team) => team.stats?.tov, format: (team) => cellNumber(team.stats?.tov), invert: true },
  ];
}

function TeamStatsView({ seasonYear }) {
  const { data, meta, loading, refreshing, error, refresh } = useTeamStats(seasonYear);
  const [search, setSearch] = useState('');
  const [conference, setConference] = useState('ALL');
  const [division, setDivision] = useState('ALL');
  const [period, setPeriod] = useState('season');
  const [periodMap, setPeriodMap] = useState({});
  const [periodLoading, setPeriodLoading] = useState(false);
  const [teamView, setTeamView] = useState('overview');
  const [statFilters, setStatFilters] = useState(() => ({ ...EMPTY_TEAM_FILTERS }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState({ key: 'winPct', direction: 'desc' });

  const isEspnSource = data?.source === 'ESPN';
  const isSubPeriod = period !== 'season';
  const activePeriodLabel = timePeriodLabel(period);
  const columns = useMemo(() => teamColumnsForMode(teamView), [teamView]);

  useEffect(() => {
    setPeriodMap({});
    if (!isSubPeriod || !isEspnSource) {
      setPeriodLoading(false);
      return undefined;
    }
    let cancelled = false;
    setPeriodLoading(true);
    fetchTeamPeriodStats(seasonYear, period)
      .then(({ data: payload }) => {
        if (!cancelled) setPeriodMap(payload?.stats || {});
      })
      .catch(() => {
        if (!cancelled) setPeriodMap({});
      })
      .finally(() => {
        if (!cancelled) setPeriodLoading(false);
      });
    return () => { cancelled = true; };
  }, [isSubPeriod, isEspnSource, period, seasonYear]);

  useEffect(() => {
    if (!isEspnSource && period !== 'season') setPeriod('season');
  }, [isEspnSource, period]);

  useEffect(() => {
    if (!isSubPeriod) return;
    setStatFilters((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const def of TEAM_FILTER_DEFS) {
        if (def.fullSeasonOnly && next[def.id]) {
          next[def.id] = '';
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [isSubPeriod]);

  const baseTeams = useMemo(() => {
    const raw = data?.teams || [];
    if (!isSubPeriod || !isEspnSource) return raw;
    return raw
      .map((team) => {
        const p = periodMap[team.abbreviation];
        if (!p) return null;
        return {
          ...team,
          wins: p.wins,
          losses: p.losses,
          gamesPlayed: p.gamesPlayed,
          record: p.record,
          winPct: p.winPct,
          ppg: p.ppg,
          oppPpg: p.oppPpg,
          diff: p.diff,
          pythWinPct: p.pythWinPct,
          luck: p.luck,
          expWins: p.expWins,
          expLosses: p.expLosses,
          streak: p.streak,
          ortg: null,
          drtg: null,
          netRtg: null,
          pace: null,
          tsPct: null,
          efgPct: null,
          threePtAr: null,
          ftr: null,
          tovPct: null,
          orbPct: null,
          drbPct: null,
          oppEfgPct: null,
          oppTsPct: null,
          oppTovPct: null,
          oppFtr: null,
          oppThreePtAr: null,
          astPct: null,
          astToRatio: null,
          stlPct: null,
          blkPct: null,
          stocks: null,
          ptsPerShot: null,
          tovDiff: null,
          rebDiff: null,
          pfDiff: null,
          oppStats: {},
          stats: {},
        };
      })
      .filter(Boolean);
  }, [data, isSubPeriod, isEspnSource, periodMap]);

  const teams = useMemo(() => {
    const list = filterTeams(baseTeams, {
      search,
      conference,
      division,
      filters: statFilters,
    });
    const column = columns.find((entry) => entry.id === sort.key);
    if (!column?.accessor) return list;
    return [...list].sort((a, b) => {
      const aValue = column.accessor(a);
      const bValue = column.accessor(b);
      if (aValue == null && bValue == null) return 0;
      if (aValue == null) return 1;
      if (bValue == null) return -1;
      const direction = sort.direction === 'asc' ? 1 : -1;
      if (typeof aValue === 'string') return aValue.localeCompare(bValue) * direction;
      return (aValue - bValue) * direction;
    });
  }, [baseTeams, search, conference, division, statFilters, columns, sort]);

  const presets = useMemo(() => buildTeamFilterPresets({ isSubPeriod }), [isSubPeriod]);
  const activeFilterCount = useMemo(() => countActiveTeamFilters(statFilters), [statFilters]);
  const activeChips = useMemo(() => getActiveTeamFilterChips(statFilters), [statFilters]);
  const cohortSummary = useMemo(() => summarizeTeamCohort(teams), [teams]);
  const hasAnyFilter = Boolean(search.trim()) || conference !== 'ALL' || division !== 'ALL' || period !== 'season' || activeFilterCount > 0;
  const sortColumn = columns.find((column) => column.id === sort.key) || columns[0];

  const updateFilter = (id, value) => {
    setStatFilters((prev) => ({ ...prev, [id]: value }));
  };

  const applyPreset = (preset) => {
    setStatFilters((prev) => ({ ...prev, ...preset.values }));
  };

  const resetAllFilters = () => {
    setSearch('');
    setConference('ALL');
    setDivision('ALL');
    setPeriod('season');
    setStatFilters({ ...EMPTY_TEAM_FILTERS });
  };

  const handleViewChange = (nextView) => {
    setTeamView(nextView);
    const nextColumns = teamColumnsForMode(nextView);
    if (!nextColumns.some((column) => column.id === sort.key)) {
      const defaultKey = nextView === 'defense' ? 'drtg' : nextView === 'fourFactors' ? 'netRtg' : nextView === 'offense' ? 'ortg' : nextView === 'shooting' ? 'efgPct' : 'winPct';
      const defaultCol = nextColumns.find((col) => col.id === defaultKey);
      setSort({ key: defaultCol ? defaultKey : 'winPct', direction: defaultCol?.defaultDirection || (defaultCol?.invert ? 'asc' : 'desc') });
    }
  };

  const handleExportCsv = () => {
    const csv = buildTeamCsv(teams, columns);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fullcourt-teams-${data?.seasonLabel || seasonYear}-${period.replace(':', '-')}-${teamView}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleSort = (key) => {
    const column = columns.find((entry) => entry.id === key);
    setSort((previous) => ({
      key,
      direction: previous.key === key
        ? (previous.direction === 'desc' ? 'asc' : 'desc')
        : (column?.defaultDirection || (column?.invert ? 'asc' : 'desc')),
    }));
  };

  return (
    <>
      <div className="stats-toolbar stats-toolbar--players">
        <label className="stats-search">
          <Search size={15} />
          <input
            type="search"
            placeholder="Find a team"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="stats-filter">
          <span>Conf</span>
          <select value={conference} onChange={(event) => setConference(event.target.value)}>
            <option value="ALL">All</option>
            {TEAM_CONFERENCES.map((conf) => <option key={conf} value={conf}>{conf}</option>)}
          </select>
        </label>
        <label className="stats-filter">
          <span>Div</span>
          <select value={division} onChange={(event) => setDivision(event.target.value)}>
            <option value="ALL">All divisions</option>
            {TEAM_DIVISIONS.map((div) => <option key={div} value={div}>{div}</option>)}
          </select>
        </label>
        <label className="stats-filter">
          <span>Period</span>
          <select
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            disabled={!isEspnSource}
            title={isEspnSource ? 'Filter team game results by time period' : 'Time period splits are available for the live ESPN season'}
            aria-label="Select team time period"
          >
            {PLAYER_TIME_PERIODS.map((section) => (
              <optgroup key={section.group} label={section.group}>
                {section.options.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={`stats-filters-toggle ${filtersOpen || activeFilterCount > 0 ? 'is-active' : ''}`}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>Filters</span>
          {activeFilterCount > 0 ? <em>{activeFilterCount}</em> : null}
        </button>
        {hasAnyFilter ? (
          <button type="button" className="stats-filters-clear" onClick={resetAllFilters}>
            <RotateCcw size={12} aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}
        <span className="stats-toolbar-note" aria-live="polite">
          {periodLoading
            ? `Loading ${activePeriodLabel}…`
            : `${teams.length} teams · ${isSubPeriod ? `${activePeriodLabel} · ` : ''}${sortColumn.label} ${sort.direction === 'asc' ? '↑' : '↓'}`}
        </span>
        {meta?.stale ? <span className="stats-stale" title={meta.warning || 'Cached league snapshot'}>cached</span> : null}
      </div>

      {filtersOpen ? (
        <section className="stats-filter-drawer" aria-label="Team stat filters">
          <div className="stats-filter-presets">
            <span className="stats-filter-section-label">Quick presets</span>
            <div className="stats-filter-preset-list">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="stats-preset-chip"
                  onClick={() => applyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="stats-filter-groups">
            {TEAM_FILTER_GROUPS.map((group) => {
              const defs = TEAM_FILTER_DEFS.filter((def) => def.group === group);
              return (
                <div className="stats-filter-group" key={group}>
                  <h4>
                    {group}
                    {isSubPeriod && defs.some((d) => d.fullSeasonOnly) ? <small> · box/rating filters need Full season</small> : null}
                  </h4>
                  <div className="stats-filter-grid">
                    {defs.map((def) => {
                      const disabled = Boolean(isSubPeriod && def.fullSeasonOnly);
                      return (
                        <label
                          key={def.id}
                          className={`stats-num-filter ${disabled ? 'is-disabled' : ''}`}
                        >
                          <span>{def.label}</span>
                          <div className="stats-num-input-wrap">
                            <input
                              type="number"
                              inputMode="decimal"
                              step={def.step}
                              min={def.min}
                              max={def.max}
                              placeholder={def.placeholder}
                              value={statFilters[def.id]}
                              disabled={disabled}
                              onChange={(event) => updateFilter(def.id, event.target.value)}
                            />
                            {def.suffix ? <em>{def.suffix}</em> : null}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {activeChips.length > 0 ? (
        <div className="stats-active-chips" aria-label="Active team filters">
          {activeChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="stats-active-chip"
              onClick={() => updateFilter(chip.id, '')}
              aria-label={`Remove filter ${chip.text}`}
            >
              <span>{chip.text}</span>
              <X size={11} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            className="stats-active-chip-clear"
            onClick={() => setStatFilters({ ...EMPTY_TEAM_FILTERS })}
          >
            Clear stat filters
          </button>
        </div>
      ) : null}

      {meta?.stale && meta?.warning ? (
        <p className="stats-fallback-note" role="status">{meta.warning}</p>
      ) : null}

      {error && !data ? (
        <ErrorState title="Team stats unavailable" error={error} onRetry={refresh} />
      ) : null}
      {loading && !data ? (
        <div className="stats-loading">
          <Skeleton className="stats-loading-bar" />
          <Skeleton className="stats-loading-table" />
          <LoadingLabel>Reading the league ledger…</LoadingLabel>
        </div>
      ) : null}

      {data ? (
        <>
          <EraContext era={data.era} seasonLabel={data.seasonLabel} />
          <div className="stats-view-bar">
            <SegmentedControl
              options={TEAM_STAT_MODES}
              value={teamView}
              onChange={handleViewChange}
              ariaLabel="Team stat view"
            />
            <div className="stats-view-bar-right">
              {isSubPeriod ? (
                <span className="stats-scale-badge">
                  Game results only · switch to Full season for Four Factors & shooting
                </span>
              ) : null}
              <button
                type="button"
                className="stats-export-btn"
                onClick={handleExportCsv}
                disabled={!teams.length}
                title="Download the filtered team table as CSV"
              >
                <Download size={12} aria-hidden="true" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {cohortSummary ? (
            <div className="stats-cohort-strip" aria-label="Filtered team averages">
              <span className="stats-cohort-label">Pool avg ({cohortSummary.count})</span>
              <span><em>Win%</em> {formatPercent(cohortSummary.winPct)}</span>
              <span><em>PPG</em> {cellNumber(cohortSummary.ppg)}</span>
              <span><em>OPP</em> {cellNumber(cohortSummary.oppPpg)}</span>
              <span><em>DIFF</em> {signedDecimal(cohortSummary.diff)}</span>
              <span><em>ORtg</em> {cellNumber(cohortSummary.ortg)}</span>
              <span><em>DRtg</em> {cellNumber(cohortSummary.drtg)}</span>
              <span><em>NET</em> {signedDecimal(cohortSummary.netRtg)}</span>
              <span><em>eFG%</em> {formatPercent(cohortSummary.efgPct)}</span>
              <span><em>TS%</em> {formatPercent(cohortSummary.tsPct)}</span>
            </div>
          ) : null}

          <div className="stats-table-wrap">
            <table className="stats-table stats-table--teams">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <SortHeader
                      key={column.id}
                      column={column}
                      sort={sort}
                      onSort={handleSort}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {teams.map((team, index) => (
                  <tr key={team.abbreviation}>
                    <td className="stats-team-cell">
                      <span className="stats-row-rank">{index + 1}</span>
                      <TeamLogo team={team} size={25} />
                      <span>
                        <strong>{team.displayName}</strong>
                        <small>{team.abbreviation}{team.divisionName ? ` · ${team.divisionName}` : ''}</small>
                      </span>
                    </td>
                    {columns.slice(1).map((column) => {
                      const val = column.accessor ? column.accessor(team) : null;
                      const tone = column.highlight && typeof val === 'number' && Number.isFinite(val)
                        ? (val >= 0 ? ' is-positive' : ' is-negative')
                        : '';
                      return (
                        <td
                          key={column.id}
                          className={`stats-number${tone}`}
                          title={column.title ? column.title(team) : undefined}
                        >
                          {column.format(team)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!teams.length && !periodLoading ? <p className="stats-empty">No teams match these filters.</p> : null}
          <SourceNote>
            {data.source === 'ESPN'
              ? `Live ${data.seasonLabel} team stats, Four Factors, splits, Pythagorean expectation and time periods via ESPN.`
              : 'Team stats and league context via Basketball Reference with derived Pythagorean expectation and shooting ratios.'}
            {' '}{refreshing ? 'Refreshing…' : data.source === 'ESPN' ? 'Cached for five minutes.' : 'Cached for one hour.'}
          </SourceNote>
        </>
      ) : null}
    </>
  );
}

const BASE_PLAYER_COLUMNS = [
  { id: 'name', label: 'Player', defaultDirection: 'asc', accessor: (player) => player.name, format: (player) => player.name },
  { id: 'team', label: 'Team', defaultDirection: 'asc', accessor: (player) => player.team, format: (player) => player.team },
  { id: 'games', label: 'GP', accessor: (player) => player.games, format: (player) => formatNumber(player.games) },
  { id: 'regularWinPct', label: 'Team W%', accessor: (player) => player.regularWinPct, format: (player) => formatPercent(player.regularWinPct) },
  {
    id: 'playedWinPct',
    label: 'W% Played',
    accessor: (player) => player.playedWinPct,
    format: (player) => formatPercent(player.playedWinPct),
    title: (player) => (player.playedWins != null && player.playedLosses != null
      ? `${player.playedWins}-${player.playedLosses} in games played`
      : undefined),
  },
];

function playerColumnsForMode(mode) {
  const scaledCol = (id, label, digits = 1) => ({
    id,
    label,
    accessor: (player) => player.scaled?.[id],
    format: (player) => (digits === 0 ? formatNumber(player.scaled?.[id]) : cellNumber(player.scaled?.[id], digits)),
  });

  if (mode === 'totals') {
    return [
      ...BASE_PLAYER_COLUMNS,
      scaledCol('min', 'MIN', 0),
      scaledCol('pts', 'PTS', 0),
      scaledCol('reb', 'REB', 0),
      scaledCol('oreb', 'ORB', 0),
      scaledCol('dreb', 'DRB', 0),
      scaledCol('ast', 'AST', 0),
      scaledCol('stl', 'STL', 0),
      scaledCol('blk', 'BLK', 0),
      scaledCol('tov', 'TOV', 0),
      scaledCol('pf', 'PF', 0),
      scaledCol('fgm', 'FGM', 0),
      scaledCol('fga', 'FGA', 0),
      scaledCol('tpm', '3PM', 0),
      scaledCol('tpa', '3PA', 0),
      scaledCol('ftm', 'FTM', 0),
      scaledCol('fta', 'FTA', 0),
      scaledCol('fpts', 'FPTS', 0),
      { id: 'ws', label: 'WS', accessor: (player) => player.advanced?.ws, format: (player) => cellNumber(player.advanced?.ws) },
      { id: 'vorp', label: 'VORP', accessor: (player) => player.advanced?.vorp, format: (player) => cellNumber(player.advanced?.vorp) },
    ];
  }

  if (mode === 'per36' || mode === 'per100') {
    const tag = mode === 'per36' ? '/36' : '/100';
    return [
      ...BASE_PLAYER_COLUMNS,
      { id: 'mpg', label: 'MPG', accessor: (player) => player.mpg, format: (player) => cellNumber(player.mpg) },
      scaledCol('pts', `PTS${tag}`),
      scaledCol('reb', `REB${tag}`),
      scaledCol('oreb', `ORB${tag}`),
      scaledCol('dreb', `DRB${tag}`),
      scaledCol('ast', `AST${tag}`),
      scaledCol('stl', `STL${tag}`),
      scaledCol('blk', `BLK${tag}`),
      scaledCol('tov', `TOV${tag}`),
      scaledCol('fgm', `FGM${tag}`),
      scaledCol('fga', `FGA${tag}`),
      scaledCol('tpm', `3PM${tag}`),
      scaledCol('tpa', `3PA${tag}`),
      scaledCol('ftm', `FTM${tag}`),
      scaledCol('fta', `FTA${tag}`),
      scaledCol('fpts', `FPTS${tag}`),
      scaledCol('gmSc', `GmSc${tag}`),
    ];
  }

  if (mode === 'advanced') {
    return [
      ...BASE_PLAYER_COLUMNS,
      { id: 'mpg', label: 'MPG', accessor: (player) => player.mpg, format: (player) => cellNumber(player.mpg) },
      { id: 'tsPct', label: 'TS%', accessor: (player) => player.extras?.tsPct, format: (player) => formatPercent(player.extras?.tsPct) },
      { id: 'efgPct', label: 'eFG%', accessor: (player) => player.extras?.efgPct, format: (player) => formatPercent(player.extras?.efgPct) },
      { id: 'threePtAr', label: '3PAr', accessor: (player) => player.extras?.threePtAr, format: (player) => formatPercent(player.extras?.threePtAr) },
      { id: 'ftr', label: 'FTr', accessor: (player) => player.extras?.ftr, format: (player) => formatPercent(player.extras?.ftr) },
      { id: 'usgPct', label: 'USG%', accessor: (player) => player.advanced?.usgPct, format: (player) => formatPercent(player.advanced?.usgPct) },
      { id: 'astToRatio', label: 'AST/TO', accessor: (player) => player.extras?.astToRatio, format: (player) => cellNumber(player.extras?.astToRatio, 2) },
      { id: 'stocks', label: 'STK', accessor: (player) => player.extras?.stocks, format: (player) => cellNumber(player.extras?.stocks) },
      { id: 'ptsPerShot', label: 'PTS/FGA', accessor: (player) => player.extras?.ptsPerShot, format: (player) => cellNumber(player.extras?.ptsPerShot, 2) },
      { id: 'fantasyScore', label: 'FPTS', accessor: (player) => player.fantasyScore, format: (player) => cellNumber(player.fantasyScore) },
      { id: 'fptsPerMin', label: 'FPTS/M', accessor: (player) => player.extras?.fptsPerMin, format: (player) => cellNumber(player.extras?.fptsPerMin, 2) },
      { id: 'gameScore', label: 'GmSc', accessor: (player) => player.gameScore, format: (player) => cellNumber(player.gameScore) },
      { id: 'per', label: 'PER', accessor: (player) => player.advanced?.per, format: (player) => cellNumber(player.advanced?.per) },
      { id: 'ows', label: 'OWS', accessor: (player) => player.advanced?.ows, format: (player) => cellNumber(player.advanced?.ows) },
      { id: 'dws', label: 'DWS', accessor: (player) => player.advanced?.dws, format: (player) => cellNumber(player.advanced?.dws) },
      { id: 'ws', label: 'WS', accessor: (player) => player.advanced?.ws, format: (player) => cellNumber(player.advanced?.ws) },
      { id: 'ws48', label: 'WS/48', accessor: (player) => player.advanced?.ws48, format: (player) => cellNumber(player.advanced?.ws48, 3) },
      { id: 'bpm', label: 'BPM', accessor: (player) => player.advanced?.bpm, format: (player) => cellNumber(player.advanced?.bpm) },
      { id: 'vorp', label: 'VORP', accessor: (player) => player.advanced?.vorp, format: (player) => cellNumber(player.advanced?.vorp) },
    ];
  }

  return [
    ...BASE_PLAYER_COLUMNS,
    { id: 'mpg', label: 'MPG', accessor: (player) => player.mpg, format: (player) => cellNumber(player.mpg) },
    { id: 'pts', label: 'PPG', accessor: (player) => player.stats?.pts, format: (player) => cellNumber(player.stats?.pts) },
    { id: 'reb', label: 'RPG', accessor: (player) => player.stats?.reb, format: (player) => cellNumber(player.stats?.reb) },
    { id: 'ast', label: 'APG', accessor: (player) => player.stats?.ast, format: (player) => cellNumber(player.stats?.ast) },
    { id: 'stl', label: 'SPG', accessor: (player) => player.stats?.stl, format: (player) => cellNumber(player.stats?.stl) },
    { id: 'blk', label: 'BPG', accessor: (player) => player.stats?.blk, format: (player) => cellNumber(player.stats?.blk) },
    { id: 'tov', label: 'TOV', accessor: (player) => player.stats?.tov, format: (player) => cellNumber(player.stats?.tov) },
    { id: 'fgPct', label: 'FG%', accessor: (player) => player.stats?.fgPct, format: (player) => formatPercent(player.stats?.fgPct) },
    { id: 'tpPct', label: '3P%', accessor: (player) => player.stats?.tpPct, format: (player) => formatPercent(player.stats?.tpPct) },
    { id: 'ftPct', label: 'FT%', accessor: (player) => player.stats?.ftPct, format: (player) => formatPercent(player.stats?.ftPct) },
    { id: 'tsPct', label: 'TS%', accessor: (player) => player.advanced?.tsPct, format: (player) => formatPercent(player.advanced?.tsPct) },
    { id: 'usgPct', label: 'USG%', accessor: (player) => player.advanced?.usgPct, format: (player) => formatPercent(player.advanced?.usgPct) },
    { id: 'fantasyScore', label: 'FPTS', accessor: (player) => player.fantasyScore, format: (player) => cellNumber(player.fantasyScore) },
    { id: 'gameScore', label: 'GmSc', accessor: (player) => player.gameScore, format: (player) => cellNumber(player.gameScore) },
    { id: 'per', label: 'PER', accessor: (player) => player.advanced?.per, format: (player) => cellNumber(player.advanced?.per) },
    { id: 'ws', label: 'WS', accessor: (player) => player.advanced?.ws, format: (player) => cellNumber(player.advanced?.ws) },
    { id: 'bpm', label: 'BPM', accessor: (player) => player.advanced?.bpm, format: (player) => cellNumber(player.advanced?.bpm) },
    { id: 'vorp', label: 'VORP', accessor: (player) => player.advanced?.vorp, format: (player) => cellNumber(player.advanced?.vorp) },
  ];
}

function PlayerSeasonSheet({ player, era, seasonLabel, onClose }) {
  const closeRef = useRef(null);
  const profile = playerEraProfile(player, era);

  useEffect(() => {
    const previous = document.activeElement;
    document.body.classList.add('drawer-open');
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('drawer-open');
      document.removeEventListener('keydown', onKeyDown);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [onClose]);

  return (
    <div className="season-sheet-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="player-season-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`${player.name} season stats`}
      >
        <button
          ref={closeRef}
          type="button"
          className="sheet-close"
          onClick={onClose}
          aria-label="Close player stats"
        >
          <X size={18} />
        </button>
        <div
          className="sheet-hero"
          style={{ '--team-color': player.team === 'TOT' ? '#f2732c' : '#3e6c92' }}
        >
          <div className="sheet-hero-copy">
            <p className="league-kicker">{seasonLabel} · player season</p>
            <h2>{player.name}</h2>
            <p>{player.teamLabel} · {player.position || '—'} · {player.age ? `${player.age} yrs` : 'Age —'}</p>
          </div>
          <PlayerAvatar player={player} size={126} />
        </div>

        <div className="sheet-body">
          <div className="sheet-section-head">
            <h3>Per game</h3>
            <span>{player.games || 0} GP · {formatDecimal(player.mpg, 1)} MPG</span>
          </div>
          <div className="sheet-stat-grid">
            {[
              ['PPG', player.stats?.pts],
              ['RPG', player.stats?.reb],
              ['APG', player.stats?.ast],
              ['SPG', player.stats?.stl],
              ['BPG', player.stats?.blk],
              ['TOV', player.stats?.tov],
            ].map(([label, value]) => (
              <div className="sheet-stat" key={label}>
                <strong>{formatDecimal(value, 1)}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>

          <div className="sheet-section-head">
            <h3>Shooting</h3>
            <span>per game splits</span>
          </div>
          <div className="sheet-shooting">
            <div><span>FG</span><strong>{formatDecimal(player.stats?.fgm, 1)}–{formatDecimal(player.stats?.fga, 1)}</strong><em>{formatPercent(player.stats?.fgPct)}</em></div>
            <div><span>3PT</span><strong>{formatDecimal(player.stats?.tpm, 1)}–{formatDecimal(player.stats?.tpa, 1)}</strong><em>{formatPercent(player.stats?.tpPct)}</em></div>
            <div><span>FT</span><strong>{formatDecimal(player.stats?.ftm, 1)}–{formatDecimal(player.stats?.fta, 1)}</strong><em>{formatPercent(player.stats?.ftPct)}</em></div>
          </div>

          <div className="sheet-section-head">
            <h3>Advanced</h3>
            <span>{profile?.usingEstimate ? 'per-100 estimated' : 'per-100 actual'}</span>
          </div>
          <div className="sheet-table">
            <div className="sheet-table-row sheet-table-head"><span>Metric</span><span>Value</span><span>Era</span></div>
            {[
              ['PER', formatDecimal(player.advanced?.per, 1), ''],
              ['FPTS', formatDecimal(player.fantasyScore, 1), 'per game'],
              ['GmSc', formatDecimal(player.gameScore, 1), 'per game'],
              ['TS%', formatPercent(player.advanced?.tsPct), profile?.adjusted?.tsPlus ? `TS+ ${formatNumber(profile.adjusted.tsPlus)}` : ''],
              ['USG%', formatPercent(player.advanced?.usgPct), ''],
              ['PTS / 100', formatDecimal(profile?.per100?.pts, 1), profile?.adjusted?.ptsPer100 ? `adj ${formatNumber(profile.adjusted.ptsPer100)}` : ''],
              ['REB / 100', formatDecimal(profile?.per100?.reb, 1), ''],
              ['AST / 100', formatDecimal(profile?.per100?.ast, 1), ''],
              ['WS', formatDecimal(player.advanced?.ws, 1), ''],
              ['BPM', formatDecimal(player.advanced?.bpm, 1), ''],
              ['VORP', formatDecimal(player.advanced?.vorp, 1), ''],
            ].map(([label, value, eraValue]) => (
              <div className="sheet-table-row" key={label}>
                <span>{label}</span><strong>{value}</strong><em>{eraValue}</em>
              </div>
            ))}
          </div>

          <div className="sheet-era-context">
            <Target size={16} />
            <span>
              {seasonLabel} league: {formatNumber(era?.ortg)} ORtg · {formatPercent(era?.tsPct)} TS ·
              {' '}{formatNumber(era?.pace)} pace
            </span>
          </div>
          <SourceNote>
            Basketball Reference season table. Era-adjusted values scale per-100 scoring to a 115.0
            ORtg baseline; TS+ indexes true shooting against the season average.
          </SourceNote>
        </div>
      </section>
    </div>
  );
}

function PlayerStatsView({ seasonYear }) {
  const openProfile = useOpenPlayer();
  const { data, meta, loading, refreshing, error, refresh } = usePlayerStats(seasonYear);
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [positionFilter, setPositionFilter] = useState('ALL');
  const [statFilters, setStatFilters] = useState(() => ({ ...EMPTY_PLAYER_FILTERS }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statView, setStatView] = useState('perGame');
  const [period, setPeriod] = useState('season');
  const [periodStatsMap, setPeriodStatsMap] = useState({});
  const [periodProgress, setPeriodProgress] = useState({ loaded: 0, total: 0, loading: false });
  const [sort, setSort] = useState({ key: 'pts', direction: 'desc' });
  const [visible, setVisible] = useState(60);
  const [selected, setSelected] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [playedRecords, setPlayedRecords] = useState({});

  const columns = useMemo(() => playerColumnsForMode(statView), [statView]);

  const { data: standings } = useStandings(seasonYear);
  const isEspnSource = data?.source === 'ESPN';
  const isSubPeriod = period !== 'season';
  const activePeriodLabel = timePeriodLabel(period);

  const players = useMemo(() => {
    const teams = standings?.conferences?.flatMap((conference) => conference.teams) || [];
    const list = [];
    for (const player of data?.players || []) {
      const winRates = teamWinRates(seasonYear, player.team, teams);
      if (isSubPeriod) {
        if (!(player.id in periodStatsMap)) continue;
        const pData = periodStatsMap[player.id];
        if (!pData) continue;
        const pace = data?.era?.pace || 100;
        const base = withDerivedPlayerStats({
          ...player,
          games: pData.games,
          mpg: pData.mpg,
          stats: pData.stats,
          advanced: {
            per: null,
            ows: null,
            dws: null,
            ws: null,
            ws48: null,
            obpm: null,
            dbpm: null,
            bpm: null,
            vorp: null,
            usgPct: null,
            tsPct: pData.advanced?.tsPct ?? pData.stats?.tsPct ?? null,
            threePtAr: pData.advanced?.threePtAr ?? null,
            ftr: pData.advanced?.ftr ?? null,
          },
          per100: null,
          per100Estimated: true,
          ...winRates,
          playedWins: pData.playedWins,
          playedLosses: pData.playedLosses,
          playedWinPct: pData.playedWinPct,
        });
        list.push({
          ...base,
          extras: getPlayerExtras(base),
          scaled: getScaledPlayerLine(base, statView, { pace }),
        });
      } else {
        const played = isEspnSource ? playedRecords[player.id] : null;
        const base = withDerivedPlayerStats({
          ...player,
          ...winRates,
          playedWins: played?.wins ?? null,
          playedLosses: played?.losses ?? null,
          playedWinPct: played?.winPct ?? null,
        });
        list.push({
          ...base,
          extras: getPlayerExtras(base),
          scaled: getScaledPlayerLine(base, statView, data?.era),
        });
      }
    }
    return list;
  }, [data, standings, seasonYear, isEspnSource, isSubPeriod, periodStatsMap, playedRecords, statView]);

  useEffect(() => {
    setPeriodStatsMap({});
    if (!isSubPeriod || !data?.players?.length) {
      setPeriodProgress({ loaded: 0, total: 0, loading: false });
      return undefined;
    }
    let cancelled = false;
    const ids = data.players.map((player) => player.id).filter((id) => /^\d+$/.test(String(id)));
    setPeriodProgress({ loaded: 0, total: ids.length, loading: true });

    const loadAll = async () => {
      let loaded = 0;
      for (let index = 0; index < ids.length; index += 60) {
        if (cancelled) return;
        const batch = ids.slice(index, index + 60);
        try {
          const { data: payload } = await fetchPlayerPeriodStats(seasonYear, batch, period);
          if (cancelled) return;
          if (payload?.stats) {
            setPeriodStatsMap((prev) => ({ ...prev, ...payload.stats }));
          }
        } catch {
          // Continue loading remaining batches on transient error.
        }
        loaded += batch.length;
        if (!cancelled) {
          setPeriodProgress({ loaded, total: ids.length, loading: loaded < ids.length });
        }
      }
      if (!cancelled) setPeriodProgress({ loaded: ids.length, total: ids.length, loading: false });
    };
    loadAll();
    return () => { cancelled = true; };
  }, [isSubPeriod, period, seasonYear, data]);

  useEffect(() => {
    setPlayedRecords({});
    if (!isEspnSource || !data?.players?.length) return undefined;
    let cancelled = false;
    const ids = data.players.map((player) => player.id).filter((id) => /^\d+$/.test(String(id)));
    const loadAll = async () => {
      for (let index = 0; index < ids.length; index += 60) {
        if (cancelled) return;
        const batch = ids.slice(index, index + 60);
        try {
          const { data: payload } = await fetchPlayedWinRates(seasonYear, batch);
          if (cancelled) return;
          if (!payload?.records) continue;
          setPlayedRecords((prev) => ({ ...prev, ...payload.records }));
        } catch {
          // Keep partial records rather than failing the whole stats table.
        }
      }
    };
    loadAll();
    return () => { cancelled = true; };
  }, [isEspnSource, seasonYear, data]);
  const teams = useMemo(
    () => [...new Set(players.map((player) => player.team))]
      .filter((team) => team && team !== 'TOT')
      .sort(),
    [players],
  );
  const positions = useMemo(
    () => [...new Set(players.map((player) => player.position).filter(Boolean))].sort(),
    [players],
  );
  const presets = useMemo(() => buildFilterPresets(players), [players]);
  const activeFilterCount = useMemo(() => countActiveStatFilters(statFilters), [statFilters]);
  const activeChips = useMemo(() => getActiveFilterChips(statFilters), [statFilters]);
  const hasAnyFilter = Boolean(search.trim()) || teamFilter !== 'ALL' || positionFilter !== 'ALL' || period !== 'season' || activeFilterCount > 0;
  const hasAdvancedValues = useMemo(
    () => !isSubPeriod && players.some((player) => player.advanced?.per != null || player.advanced?.ws != null),
    [isSubPeriod, players],
  );
  const disableBbrOnlyFilters = Boolean((isEspnSource || isSubPeriod) && !hasAdvancedValues);

  useEffect(() => {
    if (!disableBbrOnlyFilters) return;
    setStatFilters((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const def of PLAYER_FILTER_DEFS) {
        if (def.bbrOnly && next[def.id]) {
          next[def.id] = '';
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [disableBbrOnlyFilters]);

  const updateFilter = (id, value) => {
    setStatFilters((prev) => ({ ...prev, [id]: value }));
  };

  const applyPreset = (preset) => {
    setStatFilters((prev) => ({ ...prev, ...preset.values }));
  };

  const resetAllFilters = () => {
    setSearch('');
    setTeamFilter('ALL');
    setPositionFilter('ALL');
    setPeriod('season');
    setStatFilters({ ...EMPTY_PLAYER_FILTERS });
  };

  const filtered = useMemo(() => {
    const column = columns.find((entry) => entry.id === sort.key);
    return filterPlayers(players, {
      search,
      teamFilter,
      positionFilter,
      filters: statFilters,
    })
      .sort((a, b) => {
        if (!column?.accessor) return 0;
        const aValue = column.accessor(a);
        const bValue = column.accessor(b);
        if (aValue == null && bValue == null) return 0;
        if (aValue == null) return 1;
        if (bValue == null) return -1;
        const direction = sort.direction === 'asc' ? 1 : -1;
        if (typeof aValue === 'string') return aValue.localeCompare(bValue) * direction;
        return (aValue - bValue) * direction;
      });
  }, [players, columns, search, teamFilter, positionFilter, statFilters, sort]);

  const cohortSummary = useMemo(() => summarizeCohort(filtered), [filtered]);
  const per100EstimatedAny = useMemo(
    () => statView === 'per100' && filtered.some((player) => player.per100Estimated),
    [statView, filtered],
  );

  useEffect(() => setVisible(60), [search, teamFilter, positionFilter, period, statFilters, statView, seasonYear]);

  const sortColumn = columns.find((column) => column.id === sort.key) || columns[0];

  const handleViewChange = (nextView) => {
    setStatView(nextView);
    const nextColumns = playerColumnsForMode(nextView);
    if (!nextColumns.some((column) => column.id === sort.key)) {
      setSort({ key: nextView === 'advanced' ? 'per' : 'pts', direction: 'desc' });
    }
  };

  const handleExportCsv = () => {
    const csv = buildPlayerCsv(filtered, columns);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fullcourt-players-${data?.seasonLabel || seasonYear}-${period.replace(':', '-')}-${statView}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleSort = (key) => {
    const column = columns.find((entry) => entry.id === key);
    setSort((previous) => ({
      key,
      direction: previous.key === key
        ? (previous.direction === 'desc' ? 'asc' : 'desc')
        : (column?.defaultDirection || 'desc'),
    }));
  };

  const openPlayer = (player) => {
    if (selected?.id === player.id) setExpanded((value) => !value);
    else setSelected(player);
    setExpanded(true);
  };

  const minGpDropdownValue = MIN_GP_OPTIONS.includes(Number(statFilters.minGp || 0))
    ? String(Number(statFilters.minGp || 0))
    : 'custom';

  return (
    <>
      <div className="stats-toolbar stats-toolbar--players">
        <label className="stats-search">
          <Search size={15} />
          <input
            type="search"
            placeholder="Search players"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="stats-filter">
          <span>Team</span>
          <select value={teamFilter} onChange={(event) => setTeamFilter(event.target.value)}>
            <option value="ALL">All teams</option>
            {teams.map((team) => <option key={team} value={team}>{team}</option>)}
          </select>
        </label>
        <label className="stats-filter">
          <span>Pos</span>
          <select value={positionFilter} onChange={(event) => setPositionFilter(event.target.value)}>
            <option value="ALL">All positions</option>
            {positions.map((position) => <option key={position} value={position}>{position}</option>)}
          </select>
        </label>
        <label className="stats-filter">
          <span>Period</span>
          <select value={period} onChange={(event) => setPeriod(event.target.value)} aria-label="Select time period">
            {PLAYER_TIME_PERIODS.map((section) => (
              <optgroup key={section.group} label={section.group}>
                {section.options.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="stats-filter">
          <span>Min GP</span>
          <select
            value={minGpDropdownValue}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'custom') return;
              updateFilter('minGp', value === '0' ? '' : value);
            }}
          >
            {MIN_GP_OPTIONS.map((gp) => (
              <option key={gp} value={String(gp)}>
                {gp === 0 ? 'Any' : `${gp}+ GP`}
              </option>
            ))}
            {minGpDropdownValue === 'custom' ? (
              <option value="custom">{statFilters.minGp}+ GP</option>
            ) : null}
          </select>
        </label>
        <button
          type="button"
          className={`stats-filters-toggle ${filtersOpen || activeFilterCount > 0 ? 'is-active' : ''}`}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>Filters</span>
          {activeFilterCount > 0 ? <em>{activeFilterCount}</em> : null}
        </button>
        {hasAnyFilter ? (
          <button type="button" className="stats-filters-clear" onClick={resetAllFilters}>
            <RotateCcw size={12} aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}
        <span className="stats-toolbar-note" aria-live="polite">
          {periodProgress.loading
            ? `Loading ${activePeriodLabel}… ${periodProgress.loaded}/${periodProgress.total}`
            : `${filtered.length} players · ${isSubPeriod ? `${activePeriodLabel} · ` : ''}${sortColumn.label} ${sort.direction === 'asc' ? '↑' : '↓'}`}
        </span>
        {meta?.stale ? <span className="stats-stale" title={meta.warning || 'Cached league snapshot'}>cached</span> : null}
      </div>

      {filtersOpen ? (
        <section className="stats-filter-drawer" aria-label="Player stat filters">
          <div className="stats-filter-presets">
            <span className="stats-filter-section-label">Quick presets</span>
            <div className="stats-filter-preset-list">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="stats-preset-chip"
                  onClick={() => applyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="stats-filter-groups">
            {FILTER_GROUPS.map((group) => {
              const defs = PLAYER_FILTER_DEFS.filter((def) => def.group === group);
              return (
                <div className="stats-filter-group" key={group}>
                  <h4>
                    {group}
                    {group === 'Advanced' && disableBbrOnlyFilters ? <small> · PER/BPM/WS unavailable</small> : null}
                  </h4>
                  <div className="stats-filter-grid">
                    {defs.map((def) => {
                      const disabled = Boolean(disableBbrOnlyFilters && def.bbrOnly);
                      return (
                        <label
                          key={def.id}
                          className={`stats-num-filter ${disabled ? 'is-disabled' : ''}`}
                        >
                          <span>{def.label}</span>
                          <div className="stats-num-input-wrap">
                            <input
                              type="number"
                              inputMode="decimal"
                              step={def.step}
                              min={def.min}
                              max={def.max}
                              placeholder={def.placeholder}
                              value={statFilters[def.id]}
                              disabled={disabled}
                              onChange={(event) => updateFilter(def.id, event.target.value)}
                            />
                            {def.suffix ? <em>{def.suffix}</em> : null}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {activeChips.length > 0 ? (
        <div className="stats-active-chips" aria-label="Active stat filters">
          {activeChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="stats-active-chip"
              onClick={() => updateFilter(chip.id, '')}
              aria-label={`Remove filter ${chip.text}`}
            >
              <span>{chip.text}</span>
              <X size={11} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            className="stats-active-chip-clear"
            onClick={() => setStatFilters({ ...EMPTY_PLAYER_FILTERS })}
          >
            Clear stat filters
          </button>
        </div>
      ) : null}

      {meta?.stale && meta?.warning ? (
        <p className="stats-fallback-note" role="status">{meta.warning}</p>
      ) : null}

      {error && !data ? (
        <ErrorState title="Player stats unavailable" error={error} onRetry={refresh} />
      ) : null}
      {loading && !data ? (
        <div className="stats-loading">
          <Skeleton className="stats-loading-bar" />
          <Skeleton className="stats-loading-table" />
          <LoadingLabel>Loading the player ledger…</LoadingLabel>
        </div>
      ) : null}

      {data ? (
        <>
          <EraContext era={data.era} seasonLabel={data.seasonLabel} />
          <div className="stats-view-bar">
            <SegmentedControl
              options={PLAYER_STAT_MODES}
              value={statView}
              onChange={handleViewChange}
              ariaLabel="Player stat scale"
            />
            <div className="stats-view-bar-right">
              {statView === 'per100' ? (
                <span className="stats-scale-badge">
                  {per100EstimatedAny ? 'Team-pace est. per 100' : 'Exact per 100 poss'}
                </span>
              ) : null}
              <button
                type="button"
                className="stats-export-btn"
                onClick={handleExportCsv}
                disabled={!filtered.length}
                title="Download the filtered table as CSV"
              >
                <Download size={12} aria-hidden="true" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {cohortSummary ? (
            <div className="stats-cohort-strip" aria-label="Filtered player averages">
              <span className="stats-cohort-label">Pool avg ({cohortSummary.count})</span>
              <span><em>PPG</em> {cellNumber(cohortSummary.ppg)}</span>
              <span><em>TS%</em> {formatPercent(cohortSummary.tsPct)}</span>
              <span><em>AST/TO</em> {cellNumber(cohortSummary.astTo, 2)}</span>
              <span><em>FPTS</em> {cellNumber(cohortSummary.fpts)}</span>
              <span><em>PER</em> {cellNumber(cohortSummary.per)}</span>
            </div>
          ) : null}

          <div className="stats-table-wrap">
            <table className="stats-table stats-table--players">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <SortHeader
                      key={column.id}
                      column={column}
                      sort={sort}
                      onSort={handleSort}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, visible).map((player, index) => (
                  <tr
                    key={`${player.id}-${player.team}`}
                    className={selected?.id === player.id ? 'is-selected' : ''}
                    tabIndex={0}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openProfile(player); } }}
                    onClick={() => openProfile(player)}
                  >
                    <td className="stats-player-cell">
                      <span className="stats-row-rank">{index + 1}</span>
                      <PlayerAvatar player={player} size={27} />
                      <span>
                        <strong>{player.name}</strong>
                        <small>{player.position || '—'} · {player.teamLabel}</small>
                      </span>
                    </td>
                    {columns.slice(1).map((column) => (
                      <td
                        key={column.id}
                        className="stats-number"
                        title={column.title ? column.title(player) : undefined}
                      >
                        {column.format(player)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="stats-table-footer">
            <span>
              Showing {Math.min(visible, filtered.length)} of {filtered.length} players.
              {refreshing ? ' Refreshing…' : ''}
            </span>
            {visible < filtered.length ? (
              <button type="button" className="button button--ghost button--small" onClick={() => setVisible((value) => value + 80)}>
                Show more <ChevronDown size={14} />
              </button>
            ) : null}
          </div>
          <SourceNote>
            {data.source === 'ESPN'
              ? `Live ${data.seasonLabel} player stats via ESPN with ORB/DRB splits; PER, WS, BPM, VORP, FPTS and GmSc are computed locally using published Hollinger, Dean Oliver and BPM 2.0 formulas. Click a player row for career profile.`
              : 'Per-game, advanced and per-100 data via Basketball Reference; FPTS and GmSc derived locally per game. Click a player row for the full season sheet. Era Lab can compare any two player-seasons.'}
          </SourceNote>
          {expanded && selected ? (
            <PlayerSeasonSheet
              player={selected}
              era={data.era}
              seasonLabel={data.seasonLabel}
              onClose={() => setExpanded(false)}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

export default function StatsHub({ seasonYear, onSeasonChange }) {
  const [mode, setMode] = useState('teams');
  const [allTime, setAllTime] = useState(false);
  const activeGroup = STAT_MODES.find((option) => option.id === mode && option.size);
  const groupSeason = allTime ? ALL_TIME : seasonYear;

  function selectSeason(value) {
    if (activeGroup) setAllTime(value === ALL_TIME);
    if (value !== ALL_TIME) onSeasonChange(value);
  }

  return (
    <div className="league-page stats-page">
      <LeagueHeader
        eyebrow="NBA · LEAGUE STATS"
        title="The numbers behind the league"
        description="Browse team stats, explore player seasons, and rank groups of teammates."
        actions={<SeasonSelect value={activeGroup ? groupSeason : seasonYear}
          onChange={selectSeason} options={SEASONS} extraOption={activeGroup ? ALL_TIME_OPTION : undefined} />}
      />
      <div className="stats-mode-row">
        <SegmentedControl options={STAT_MODES} value={mode} onChange={setMode} ariaLabel="Stats view" />
        <span className="stats-source-badge">
          <BarChart3 size={13} /> {seasonYear === currentSeasonYear() ? 'ESPN Live + BBR Archive' : 'Basketball Reference + ESPN'}
        </span>
      </div>
      <div className="stats-mode-content">
        {mode === 'teams' ? <TeamStatsView seasonYear={seasonYear} /> : null}
        {mode === 'players' ? <PlayerStatsView seasonYear={seasonYear} /> : null}
        {activeGroup ? <GroupStats key={groupSeason} seasonYear={groupSeason} size={activeGroup.size}
          groupName={activeGroup.groupName} /> : null}
      </div>
    </div>
  );
}
