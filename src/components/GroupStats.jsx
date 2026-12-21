import { useMemo, useState } from 'react';
import categories from '../../electron/duo-categories.json';
import { useDuoStats, useRecentGroupStats, useStandings } from '../hooks/useLeagueData.js';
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

function GroupRow({ group, rank, formatValue, allTime, isWinRate }) {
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
      <strong className="duo-combined"><span>{isWinRate ? 'Team W% ' : 'Combined '}</span>{formatValue(combined)}</strong>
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
  const [stat, setStat] = useState(DUO_CATEGORIES[0].id);
  const [mode, setMode] = useState('per-game');
  const [minimumGames, setMinimumGames] = useState(5);
  const [bestPerTeam, setBestPerTeam] = useState(true);
  const [selectedTeams, setSelectedTeams] = useState([]);
  const [playerNames, setPlayerNames] = useState(() => Array(5).fill(''));
  const [pageSize, setPageSize] = useState(() => ({ size, limit: INITIAL_LIMIT }));

  const archiveTeams = data?.teams ?? EMPTY_TEAMS;
  const recentTeams = recent.data?.teams ?? EMPTY_TEAMS;
  const teams = useMemo(() => [...archiveTeams, ...recentTeams], [archiveTeams, recentTeams]);
  const teamOptions = useMemo(() => {
    const options = new Map(teams.map((team) => {
      const key = groupTeamKey(team, allTime);
      return [key, allTime ? key : team[1]];
    }));
    return [...options].sort((a, b) => a[1].localeCompare(b[1]));
  }, [allTime, teams]);
  const limit = pageSize.size === size ? pageSize.limit : INITIAL_LIMIT;
  const winRateKey = stat === 'regularWinPct' || stat === 'playoffWinPct' ? stat : null;
  const category = DUO_CATEGORIES.find(({ id }) => id === stat) || { label: 'Team win %', column: 3 };
  const standingsTeams = useMemo(() => standings?.conferences?.flatMap((conference) => conference.teams) || [], [standings]);
  const winRates = useMemo(() => winRateKey ? (year, code, name) => {
    const live = year === currentSeasonYear() ? standingsTeams : [];
    const liveCode = live.find((team) => team.displayName === name)?.abbreviation || code;
    return teamWinRates(year, liveCode, live)[winRateKey];
  } : null, [winRateKey, standingsTeams]);
  const available = winRates || teams.some(([, , , players]) => players.some((player) => Number.isFinite(player[category.column])));
  const groups = useMemo(() => rankGroups(teams, {
    size, category, mode, minimumGames, bestPerTeam, selectedTeams,
    playerNames: playerNames.slice(0, size), allTime, limit: limit + 1, winRates,
  }), [teams, size, category, mode, minimumGames, bestPerTeam, selectedTeams, playerNames, allTime, limit, winRates]);
  const formatValue = winRates ? (value) => `${formatDecimal(value)}%` : mode === 'totals' ? formatNumber : formatDecimal;
  const incomplete = recent.data?.incomplete ?? [];
  const retry = allTime ? recent.refresh : refresh;
  const retrying = allTime ? recent.refreshing : refreshing;

  function change(setValue, value) {
    setValue(value);
    setPageSize({ size, limit: INITIAL_LIMIT });
  }

  if (loading) return <LoadingLabel>Loading teammate stats…</LoadingLabel>;
  if (error && !data) return <ErrorState error={error} title="Could not load teammate stats" onRetry={refresh} />;

  return (
    <section className="duo-stats" aria-labelledby="duo-title" style={{ '--group-size': size }}>
      <div className="duo-intro">
        <h2 id="duo-title">{allTime ? 'All Time rankings' : 'Teammate leaderboards'}</h2>
        <p>
          {winRates ? 'Rankings use the team’s win percentage for the season. Each teammate shares that team record.' : mode === 'totals'
            ? 'Combined totals add each player’s regular-season stats for this team.'
            : 'Combined per game adds each player’s individual regular-season average for the team.'}
        </p>
        {allTime ? <p>Each result represents one season. The same teammates can appear in different seasons.</p> : null}
      </div>
      <div className="duo-filters">
        <label>
          Stat
          <select value={stat} onChange={(event) => change(setStat, event.target.value)}>
            {DUO_CATEGORIES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            <option value="regularWinPct">Regular season team win %</option>
            <option value="playoffWinPct">Playoff team win %</option>
          </select>
        </label>
        <label>
          Measure
          <select value={mode} onChange={(event) => change(setMode, event.target.value)}>
            <option value="per-game">Per game</option>
          <option value="totals">Season totals</option>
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
          <select value={minimumGames} onChange={(event) => change(setMinimumGames, Number(event.target.value))}>
            <option value={1}>1 game</option>
            <option value={5}>5 games</option>
            <option value={10}>10 games</option>
            <option value={20}>20 games</option>
            <option value={40}>40 games</option>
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
      <TeamFilter
        teams={teamOptions}
        selected={selectedTeams}
        onToggle={(code) => change(setSelectedTeams, (current) => current.includes(code)
          ? current.filter((team) => team !== code)
          : [...current, code])}
        onClear={() => change(setSelectedTeams, [])}
      />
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
        <h3>{category.label} <span>· {mode === 'totals' ? 'season totals' : 'per game'}</span></h3>
        {groups.length ? <span>{groups.length > limit ? `Top ${limit}` : groups.length} {groupName}</span> : null}
      </div>
      {groups.length ? (
        <>
          <div className="duo-grid-heading" aria-hidden="true">
            <span>Rank</span><span>{allTime ? 'Team and season' : 'Team'}</span><span>Players</span><span>Combined</span>
          </div>
          <ol className="duo-results" aria-label={`Rankings for ${category.label.toLowerCase()}`}>
            {groups.slice(0, limit).map((group, index) => (
              <GroupRow key={JSON.stringify([group.season, group.team.code, ...group.players.map(({ id }) => id)])}
                group={group} rank={index + 1} formatValue={formatValue} allTime={allTime} isWinRate={Boolean(winRates)} />
            ))}
          </ol>
          {groups.length > limit ? (
            <button type="button" className="button button--ghost button--small" onClick={() => setPageSize({ size, limit: limit + INITIAL_LIMIT })}>
              Show more {groupName}
            </button>
          ) : null}
        </>
      ) : (
        <p className="duo-status" role="status">
          {available ? 'No teammate groups match these filters.' : 'This stat is unavailable for the selected seasons.'}
        </p>
      )}
      <SourceNote>{allTime
        ? `Regular-season archive through ${seasonLabelFor(data?.through)} from Basketball Reference. Newer seasons from ESPN.`
        : `Regular-season team stats from ${data?.source}.`}</SourceNote>
    </section>
  );
}
