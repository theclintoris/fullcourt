import { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import categories from '../../electron/duo-categories.json';
import {
  useDuoStats,
  usePlayerStats,
  useRecentGroupStats,
  useStandings,
  useTeamStats,
} from '../hooks/useLeagueData.js';
import { fetchPlayerPeriodStats } from '../lib/api.js';
import {
  EMPTY_GROUP_FILTERS,
  GROUP_EXTRA_CATEGORIES,
  GROUP_FILTER_DEFS,
  GROUP_FILTER_GROUPS,
  GROUP_MEASURE_OPTIONS,
  buildGroupCsv,
  buildGroupFilterPresets,
  countActiveGroupFilters,
  extractEspnAthleteId,
  getActiveGroupFilterChips,
  matchesGroupCombinedFilters,
  matchesGroupPlayerFilters,
  resolveGroupPlayer,
} from '../lib/group-filters.js';
import { PLAYER_TIME_PERIODS, timePeriodLabel } from '../lib/player-views.js';
import { ALL_TIME, groupTeamKey, rankGroups } from '../lib/stat-groups.js';
import { formatDecimal, formatNumber } from '../lib/format.js';
import { currentSeasonYear, seasonLabelFor } from '../lib/season.js';
import { teamWinRates } from '../lib/team-win-rates.js';
import { SourceNote } from './LeagueChrome.jsx';
import { ErrorState, LoadingLabel, TeamLogo } from './ui.jsx';
import { PlayerLink } from './PlayerProfile.jsx';
import '../styles/duo-stats.css';

const INITIAL_LIMIT = 10;
const EMPTY_TEAMS = [];
const DUO_CATEGORIES = categories.map(([id, label], index) => ({ id, label, column: index + 3 }));
const ALL_GROUP_CATEGORIES = [...DUO_CATEGORIES, ...GROUP_EXTRA_CATEGORIES];
const MIN_GAME_OPTIONS = [1, 2, 3, 5, 10, 15, 20, 30, 40, 50, 60];

function GroupRow({ group, rank, formatValue, allTime, isWinRate, isAverage }) {
  const { team, players, combined, season } = group;
  return (
    <li className="duo-row">
      <span className="duo-rank">{rank}</span>
      <div className="duo-team">
        <TeamLogo team={{
          abbreviation: team.code,
          logo: `https://a.espncdn.com/i/teamlogos/nba/500/${team.logoCode}.png`,
        }} size={23} />
        <div>
          <span>{team.name}</span>
          {allTime ? <span className="duo-season">{seasonLabelFor(season)}</span> : null}
        </div>
      </div>
      <div className="duo-players">
        {players.map((player) => (
          <div className="duo-player" key={player.id}>
            <strong><PlayerLink player={player} /></strong>
            <span>{formatValue(player.value)} · {player.games} GP</span>
          </div>
        ))}
      </div>
      <strong className="duo-combined">
        <span>{isWinRate ? 'Team W% ' : isAverage ? 'Avg ' : 'Combined '}</span>
        {formatValue(combined)}
      </strong>
    </li>
  );
}

function TeamFilter({ teams, selected, onToggle, onClear }) {
  return (
    <details className="duo-team-filter">
      <summary>{selected.length ? `Teams · ${selected.length} selected` : 'Teams · All teams'}</summary>
      <div className="duo-team-options">
        <button type="button" className="button button--ghost button--small" disabled={!selected.length} onClick={onClear}>
          Clear teams
        </button>
        <div className="duo-team-grid">
          {teams.map(([code, name]) => (
            <label key={code}>
              <input type="checkbox" checked={selected.includes(code)} onChange={() => onToggle(code)} />
              {name}
            </label>
          ))}
        </div>
      </div>
    </details>
  );
}

export default function GroupStats({ seasonYear, size, groupName }) {
  const allTime = seasonYear === ALL_TIME;
  const { data, meta, loading, refreshing, error, refresh } = useDuoStats(seasonYear);
  const recent = useRecentGroupStats(allTime);
  const { data: standings } = useStandings(currentSeasonYear());
  const { data: seasonPlayers } = usePlayerStats(seasonYear, !allTime);
  const { data: seasonTeams } = useTeamStats(seasonYear, !allTime);

  const [stat, setStat] = useState(DUO_CATEGORIES[0].id);
  const [mode, setMode] = useState('per-game');
  const [period, setPeriod] = useState('season');
  const [periodStatsMap, setPeriodStatsMap] = useState({});
  const [periodProgress, setPeriodProgress] = useState({ loaded: 0, total: 0, loading: false });
  const [minimumGames, setMinimumGames] = useState(5);
  const [bestPerTeam, setBestPerTeam] = useState(true);
  const [selectedTeams, setSelectedTeams] = useState([]);
  const [playerNames, setPlayerNames] = useState(() => Array(5).fill(''));
  const [groupFilters, setGroupFilters] = useState(() => ({ ...EMPTY_GROUP_FILTERS }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pageSize, setPageSize] = useState(() => ({ size, limit: INITIAL_LIMIT }));

  const archiveTeams = data?.teams ?? EMPTY_TEAMS;
  const recentTeams = recent.data?.teams ?? EMPTY_TEAMS;
  const teams = useMemo(() => [...archiveTeams, ...recentTeams], [archiveTeams, recentTeams]);

  const isEspnSeason = !allTime && data?.source === 'ESPN';
  const isSubPeriod = isEspnSeason && period !== 'season';
  const activePeriodLabel = timePeriodLabel(period);

  useEffect(() => {
    if (!isEspnSeason && period !== 'season') setPeriod('season');
  }, [isEspnSeason, period]);

  useEffect(() => {
    if (!isSubPeriod && stat === 'playedWinPct') setStat('pts');
  }, [isSubPeriod, stat]);

  const espnAthleteIds = useMemo(() => {
    if (!isEspnSeason) return [];
    const ids = new Set();
    for (const entry of teams) {
      for (const row of entry?.[3] || []) {
        const athleteId = extractEspnAthleteId(row?.[0]);
        if (athleteId) ids.add(athleteId);
      }
    }
    return [...ids];
  }, [isEspnSeason, teams]);

  useEffect(() => {
    setPeriodStatsMap({});
    if (!isSubPeriod || !espnAthleteIds.length) {
      setPeriodProgress({ loaded: 0, total: 0, loading: false });
      return undefined;
    }
    let cancelled = false;
    setPeriodProgress({ loaded: 0, total: espnAthleteIds.length, loading: true });

    const loadAll = async () => {
      let loaded = 0;
      for (let index = 0; index < espnAthleteIds.length; index += 60) {
        if (cancelled) return;
        const batch = espnAthleteIds.slice(index, index + 60);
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
          setPeriodProgress({ loaded, total: espnAthleteIds.length, loading: loaded < espnAthleteIds.length });
        }
      }
      if (!cancelled) setPeriodProgress({ loaded: espnAthleteIds.length, total: espnAthleteIds.length, loading: false });
    };
    loadAll();
    return () => { cancelled = true; };
  }, [isSubPeriod, period, seasonYear, espnAthleteIds]);

  const enrichedPlayers = useMemo(() => {
    const byIdTeam = new Map();
    const byId = new Map();
    if (allTime || !seasonPlayers?.players?.length) return { byIdTeam, byId };
    for (const player of seasonPlayers.players) {
      const id = String(player.id || '');
      if (!id) continue;
      byIdTeam.set(`${id}|${player.team}`, player);
      if (!byId.has(id) || player.team === 'TOT') byId.set(id, player);
    }
    return { byIdTeam, byId };
  }, [allTime, seasonPlayers]);

  const hasEnriched = !allTime && (isSubPeriod || enrichedPlayers.byId.size > 0);
  const hasAdvanced = !allTime && !isSubPeriod && (seasonPlayers?.players || []).some(
    (p) => p.advanced?.per != null || p.advanced?.ws != null || p.advanced?.bpm != null,
  );

  const teamPaceByCode = useMemo(() => {
    const map = new Map();
    for (const team of seasonTeams?.teams || []) {
      if (team?.abbreviation && Number.isFinite(team.pace)) map.set(team.abbreviation, team.pace);
    }
    return map;
  }, [seasonTeams]);

  const defaultPace = seasonTeams?.era?.pace || 100;

  useEffect(() => {
    if (!hasEnriched && stat === 'gmSc') setStat('pts');
    if (!hasEnriched && (mode === 'per36' || mode === 'per100')) setMode('per-game');
  }, [hasEnriched, stat, mode]);

  useEffect(() => {
    setGroupFilters((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const def of GROUP_FILTER_DEFS) {
        if ((def.needsEnriched && !hasEnriched) || (def.needsSeasonAdvanced && !hasAdvanced)) {
          if (next[def.id]) {
            next[def.id] = '';
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [hasEnriched, hasAdvanced]);

  const teamOptions = useMemo(() => {
    const options = new Map(teams.map((team) => {
      const key = groupTeamKey(team, allTime);
      return [key, allTime ? key : team[1]];
    }));
    return [...options].sort((a, b) => a[1].localeCompare(b[1]));
  }, [allTime, teams]);

  const limit = pageSize.size === size ? pageSize.limit : INITIAL_LIMIT;
  const activeCategory = ALL_GROUP_CATEGORIES.find(({ id }) => id === stat) || DUO_CATEGORIES[0];
  const isTeamWinRate = stat === 'regularWinPct' || stat === 'playoffWinPct';
  const isAverage = Boolean(activeCategory.isAverage);
  const standingsTeams = useMemo(() => standings?.conferences?.flatMap((conference) => conference.teams) || [], [standings]);
  const winRates = useMemo(() => (isTeamWinRate ? (year, code, name) => {
    const live = year === currentSeasonYear() ? standingsTeams : [];
    const liveCode = live.find((team) => team.displayName === name)?.abbreviation || code;
    return teamWinRates(year, liveCode, live)[stat];
  } : null), [isTeamWinRate, stat, standingsTeams]);

  const effectiveMinGames = Number(groupFilters.minGp) || minimumGames;
  const activeFilterCount = useMemo(() => countActiveGroupFilters(groupFilters), [groupFilters]);
  const activeChips = useMemo(() => getActiveGroupFilterChips(groupFilters), [groupFilters]);
  const presets = useMemo(
    () => buildGroupFilterPresets(size, teams, { hasEnriched, hasAdvanced }),
    [size, teams, hasEnriched, hasAdvanced],
  );
  const hasAnyFilter = activeFilterCount > 0
    || period !== 'season'
    || selectedTeams.length > 0
    || playerNames.slice(0, size).some((n) => n.trim());

  const playerFilter = useMemo(() => (activeFilterCount > 0
    ? (player) => matchesGroupPlayerFilters(player, groupFilters)
    : null), [activeFilterCount, groupFilters]);

  const combinedFilter = useMemo(() => (groupFilters.minCombined || groupFilters.maxCombined
    ? (combined) => matchesGroupCombinedFilters(combined, groupFilters)
    : null), [groupFilters]);

  const resolvePlayer = useMemo(() => {
    if (isTeamWinRate && !isSubPeriod && !hasEnriched && activeFilterCount === 0) return null;
    return (row, { team, winRate }) => {
      const athleteId = extractEspnAthleteId(row[0]);
      const lookupId = athleteId || String(row[0] || '');
      const enriched = enrichedPlayers.byIdTeam.get(`${lookupId}|${team.code}`)
        || enrichedPlayers.byId.get(lookupId)
        || null;
      const periodStat = isSubPeriod && athleteId ? periodStatsMap[athleteId] : null;
      const teamPace = teamPaceByCode.get(team.code) || defaultPace;
      return resolveGroupPlayer(row, {
        category: activeCategory,
        mode,
        enriched,
        periodStat,
        teamPace,
        isSubPeriod,
        winRate,
      });
    };
  }, [
    isTeamWinRate,
    isSubPeriod,
    hasEnriched,
    activeFilterCount,
    enrichedPlayers,
    periodStatsMap,
    teamPaceByCode,
    defaultPace,
    activeCategory,
    mode,
  ]);

  const allGroups = useMemo(() => rankGroups(teams, {
    size,
    category: activeCategory,
    mode,
    minimumGames: effectiveMinGames,
    bestPerTeam,
    selectedTeams,
    playerNames: playerNames.slice(0, size),
    allTime,
    limit: limit + 1,
    winRates,
    resolvePlayer,
    playerFilter,
    combinedFilter,
    isAverage,
  }), [
    teams,
    size,
    activeCategory,
    mode,
    effectiveMinGames,
    bestPerTeam,
    selectedTeams,
    playerNames,
    allTime,
    limit,
    winRates,
    resolvePlayer,
    playerFilter,
    combinedFilter,
    isAverage,
  ]);

  const formatValue = isTeamWinRate || activeCategory.id === 'playedWinPct'
    ? (value) => `${formatDecimal(value)}%`
    : mode === 'totals'
      ? formatNumber
      : formatDecimal;

  const measureLabel = GROUP_MEASURE_OPTIONS.find((m) => m.id === mode)?.label || 'Per game';
  const available = isTeamWinRate
    || (activeCategory.id === 'playedWinPct' ? isSubPeriod : false)
    || activeCategory.id === 'fpts'
    || activeCategory.id === 'stocks'
    || (activeCategory.id === 'gmSc' ? hasEnriched : false)
    || teams.some(([, , , players]) => players.some((player) => Number.isFinite(player[activeCategory.column])));

  const cohortAvg = useMemo(() => {
    const shown = allGroups.slice(0, limit);
    if (!shown.length) return null;
    const sum = shown.reduce((acc, g) => acc + (Number.isFinite(g.combined) ? g.combined : 0), 0);
    return sum / shown.length;
  }, [allGroups, limit]);

  const incomplete = recent.data?.incomplete ?? [];
  const retry = allTime ? recent.refresh : refresh;
  const retrying = allTime ? recent.refreshing : refreshing;

  function change(setValue, value) {
    setValue(value);
    setPageSize({ size, limit: INITIAL_LIMIT });
  }

  function updateGroupFilter(id, value) {
    if (id === 'minGp') {
      const num = Number(value);
      setMinimumGames(Number.isFinite(num) && num > 0 ? num : 1);
    }
    setGroupFilters((prev) => ({ ...prev, [id]: value }));
    setPageSize({ size, limit: INITIAL_LIMIT });
  }

  function handlePeriodChange(nextPeriod) {
    setPeriod(nextPeriod);
    if (nextPeriod !== 'season' && minimumGames >= 5 && !groupFilters.minGp) {
      setMinimumGames(1);
    } else if (nextPeriod === 'season' && minimumGames === 1 && !groupFilters.minGp) {
      setMinimumGames(5);
    }
    setPageSize({ size, limit: INITIAL_LIMIT });
  }

  function applyPreset(preset) {
    setGroupFilters((prev) => ({ ...prev, ...preset.values }));
    if (preset.values.minGp) setMinimumGames(Number(preset.values.minGp) || 1);
    setPageSize({ size, limit: INITIAL_LIMIT });
  }

  function resetAllFilters() {
    setPeriod('season');
    setMinimumGames(5);
    setSelectedTeams([]);
    setPlayerNames(Array(5).fill(''));
    setGroupFilters({ ...EMPTY_GROUP_FILTERS });
    setPageSize({ size, limit: INITIAL_LIMIT });
  }

  function handleExportCsv() {
    const csv = buildGroupCsv(allGroups.slice(0, limit), {
      allTime,
      formatValue,
      isWinRate: isTeamWinRate || activeCategory.id === 'playedWinPct',
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fullcourt-${groupName.replace(/\s+/g, '-')}-${allTime ? 'all-time' : seasonYear}-${period.replace(':', '-')}-${stat}-${mode}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const minGpValue = MIN_GAME_OPTIONS.includes(effectiveMinGames) ? String(effectiveMinGames) : 'custom';

  if (loading) return <LoadingLabel>Loading teammate stats…</LoadingLabel>;
  if (error && !data) return <ErrorState error={error} title="Could not load teammate stats" onRetry={refresh} />;

  return (
    <section className="duo-stats" aria-labelledby="duo-title" style={{ '--group-size': size }}>
      <div className="duo-intro">
        <h2 id="duo-title">{allTime ? 'All Time rankings' : 'Teammate leaderboards'}</h2>
        <p>
          {isTeamWinRate
            ? 'Rankings use the team’s win percentage for the season. Each teammate shares that team record.'
            : activeCategory.id === 'playedWinPct'
              ? 'Average team win % across the games each teammate played in the selected time period.'
              : mode === 'totals'
                ? `Combined totals add each player’s ${isSubPeriod ? activePeriodLabel.toLowerCase() : 'regular-season'} stats for this team.`
                : mode === 'per36'
                  ? 'Combined per-36 rates scale each player’s average to 36 minutes.'
                  : mode === 'per100'
                    ? 'Combined per-100-possession rates scale each player using team pace.'
                    : `Combined per game adds each player’s individual ${isSubPeriod ? activePeriodLabel.toLowerCase() : 'regular-season'} average.`}
        </p>
        {allTime ? <p>Each result represents one season. The same teammates can appear in different seasons.</p> : null}
      </div>

      <div className="duo-filters">
        <label>
          Stat
          <select value={stat} onChange={(event) => change(setStat, event.target.value)}>
            <optgroup label="Box score">
              {DUO_CATEGORIES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </optgroup>
            <optgroup label="Derived & impact">
              <option value="fpts">Fantasy score (FPTS)</option>
              <option value="gmSc" disabled={!hasEnriched}>Game Score (GmSc){!hasEnriched ? ' (single season)' : ''}</option>
              <option value="stocks">Stocks (STL+BLK)</option>
              <option value="playedWinPct" disabled={!isSubPeriod}>Avg W% Played{!isSubPeriod ? ' (pick period)' : ''}</option>
            </optgroup>
            <optgroup label="Team record">
              <option value="regularWinPct">Regular season team win %</option>
              <option value="playoffWinPct">Playoff team win %</option>
            </optgroup>
          </select>
        </label>
        <label>
          Measure
          <select value={mode} onChange={(event) => change(setMode, event.target.value)}>
            {GROUP_MEASURE_OPTIONS.map((option) => (
              <option
                key={option.id}
                value={option.id}
                disabled={(option.id === 'per36' || option.id === 'per100') && !hasEnriched}
              >
                {option.label}{(option.id === 'per36' || option.id === 'per100') && !hasEnriched ? ' (needs MPG)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Period
          <select
            value={period}
            onChange={(event) => handlePeriodChange(event.target.value)}
            disabled={!isEspnSeason}
            title={isEspnSeason ? 'Filter teammate stats by time period' : 'Time period splits are available for the live ESPN season'}
            aria-label="Select teammate time period"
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
        <label>
          Rankings
          <select value={bestPerTeam ? 'team' : 'all'} onChange={(event) => change(setBestPerTeam, event.target.value === 'team')}>
            <option value="team">{size === 2 ? 'Best duo per team' : 'Best group per team'}</option>
            <option value="all">{size === 2 ? 'All teammate pairs' : 'All teammate groups'}</option>
          </select>
        </label>
        <label>
          Minimum games each
          <select
            value={minGpValue}
            onChange={(event) => {
              const val = event.target.value;
              if (val === 'custom') return;
              change(setMinimumGames, Number(val));
              setGroupFilters((prev) => ({ ...prev, minGp: val }));
            }}
          >
            {MIN_GAME_OPTIONS.map((gp) => (
              <option key={gp} value={String(gp)}>{gp === 1 ? '1 game' : `${gp} games`}</option>
            ))}
            {minGpValue === 'custom' ? <option value="custom">{effectiveMinGames} games</option> : null}
          </select>
        </label>
        {playerNames.slice(0, size).map((name, index) => (
          <label key={index}>
            Player {index + 1}
            <input type="search" value={name} placeholder="Search by name"
              onChange={(event) => change(setPlayerNames, playerNames.map((value, position) =>
                position === index ? event.target.value : value))} />
          </label>
        ))}
      </div>

      <div className="duo-control-row">
        <TeamFilter
          teams={teamOptions}
          selected={selectedTeams}
          onToggle={(code) => change(setSelectedTeams, (current) => current.includes(code)
            ? current.filter((team) => team !== code)
            : [...current, code])}
          onClear={() => change(setSelectedTeams, [])}
        />
        <button
          type="button"
          className={`stats-filters-toggle ${filtersOpen || activeFilterCount > 0 ? 'is-active' : ''}`}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>Stat filters</span>
          {activeFilterCount > 0 ? <em>{activeFilterCount}</em> : null}
        </button>
        {hasAnyFilter ? (
          <button type="button" className="stats-filters-clear" onClick={resetAllFilters}>
            <RotateCcw size={12} aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}
        <button
          type="button"
          className="stats-export-btn"
          onClick={handleExportCsv}
          disabled={!allGroups.length}
          title="Download ranked teammate groups as CSV"
        >
          <Download size={12} aria-hidden="true" />
          <span>CSV</span>
        </button>
      </div>

      {filtersOpen ? (
        <section className="stats-filter-drawer" aria-label="Teammate group stat filters">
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
            {GROUP_FILTER_GROUPS.map((group) => {
              const defs = GROUP_FILTER_DEFS.filter((def) => def.group === group);
              return (
                <div className="stats-filter-group" key={group}>
                  <h4>
                    {group}
                    {group === 'Advanced' && !hasAdvanced ? <small> · PER/BPM/WS need full season</small> : null}
                    {(group === 'Shooting' || group === 'Volume') && !hasEnriched ? <small> · shooting/MPG need single season</small> : null}
                  </h4>
                  <div className="stats-filter-grid">
                    {defs.map((def) => {
                      const disabled = Boolean(
                        (def.needsEnriched && !hasEnriched) || (def.needsSeasonAdvanced && !hasAdvanced),
                      );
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
                              value={groupFilters[def.id]}
                              disabled={disabled}
                              onChange={(event) => updateGroupFilter(def.id, event.target.value)}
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
        <div className="stats-active-chips" aria-label="Active teammate filters">
          {activeChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="stats-active-chip"
              onClick={() => updateGroupFilter(chip.id, '')}
              aria-label={`Remove filter ${chip.text}`}
            >
              <span>{chip.text}</span>
              <X size={11} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            className="stats-active-chip-clear"
            onClick={() => {
              setMinimumGames(isSubPeriod ? 1 : 5);
              setGroupFilters({ ...EMPTY_GROUP_FILTERS });
            }}
          >
            Clear stat filters
          </button>
        </div>
      ) : null}

      {periodProgress.loading ? (
        <p className="duo-status" role="status">
          Loading {activePeriodLabel} game logs… {periodProgress.loaded}/{periodProgress.total}
        </p>
      ) : null}
      {allTime && recent.loading ? <p className="duo-status" role="status">Checking newer seasons…</p> : null}
      {(data?.missingTeams?.length || meta?.warning || error || incomplete.length || recent.data?.stale) ? (
        <div className="duo-status" role="status">
          {data?.missingTeams?.length ? <p>Rankings exclude teams ESPN did not return: {data.missingTeams.join(', ')}.</p> : null}
          {meta?.warning ? <p>{meta.warning}</p> : null}
          {error ? <p>Could not refresh. Showing the previous results.</p> : null}
          {incomplete.length ? <p>ESPN coverage is incomplete for {incomplete.map(seasonLabelFor).join(', ')}.</p> : null}
          {recent.data?.stale ? <p>Some newer teams are using cached ESPN stats.</p> : null}
          <button type="button" className="button button--ghost button--small" disabled={retrying} onClick={retry}>
            {retrying ? 'Refreshing…' : 'Retry'}
          </button>
        </div>
      ) : null}

      <div className="duo-result-heading" aria-live="polite">
        <h3>
          <span data-stat-tip={activeCategory.id}>{activeCategory.label}</span> <span>· {isSubPeriod ? `${activePeriodLabel} · ` : ''}{measureLabel.toLowerCase()}</span>
        </h3>
        {allGroups.length ? (
          <span>
            {allGroups.length > limit ? `Top ${limit}` : allGroups.length} {groupName}
            {cohortAvg != null ? ` · avg ${formatValue(cohortAvg)}` : ''}
          </span>
        ) : null}
      </div>

      {allGroups.length ? (
        <>
          <div className="duo-grid-heading" aria-hidden="true">
            <span>Rank</span><span>{allTime ? 'Team and season' : 'Team'}</span><span>Players</span><span>{isAverage ? 'Average' : 'Combined'}</span>
          </div>
          <ol className="duo-results" aria-label={`Rankings for ${activeCategory.label.toLowerCase()}`}>
            {allGroups.slice(0, limit).map((group, index) => (
              <GroupRow
                key={JSON.stringify([group.season, group.team.code, ...group.players.map(({ id }) => id)])}
                group={group}
                rank={index + 1}
                formatValue={formatValue}
                allTime={allTime}
                isWinRate={isTeamWinRate}
                isAverage={isAverage}
              />
            ))}
          </ol>
          {allGroups.length > limit ? (
            <button type="button" className="button button--ghost button--small" onClick={() => setPageSize({ size, limit: limit + INITIAL_LIMIT })}>
              Show more {groupName}
            </button>
          ) : null}
        </>
      ) : (
        <p className="duo-status" role="status">
          {periodProgress.loading
            ? `Fetching ${activePeriodLabel} game logs…`
            : available
              ? 'No teammate groups match these filters.'
              : 'This stat is unavailable for the selected seasons.'}
        </p>
      )}
      <SourceNote>{allTime
        ? `Regular-season archive through ${seasonLabelFor(data?.through)} from Basketball Reference. Newer seasons from ESPN.`
        : `Regular-season team stats from ${data?.source}${isSubPeriod ? ` · ${activePeriodLabel} from ESPN game logs` : ''}.`}</SourceNote>
    </section>
  );
}
