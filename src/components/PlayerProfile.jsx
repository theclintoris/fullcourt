import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { usePlayerArchive } from '../hooks/usePlayerArchive.js';
import { usePlayerStats } from '../hooks/useLeagueData.js';
import { fetchPlayer } from '../lib/api.js';
import '../styles/player-profile.css';
import index from '../data/player-records-index.json';
import { findRecordPlayers, formatPlayerRecord, getPlayerHigh, indexPlayerNames } from '../lib/player-records.js';
import { currentSeasonYear, seasonLabelFor } from '../lib/season.js';
import { ErrorState, LoadingLabel } from './ui.jsx';

export const PlayerProfileContext = createContext(() => {});
export const useOpenPlayer = () => useContext(PlayerProfileContext);
const directory = indexPlayerNames(index.players);

export function PlayerLink({ player, children }) {
  const open = useOpenPlayer();
  return <button type="button" className="player-profile-link" onClick={(event) => {
    event.stopPropagation();
    open(player);
  }}>{children || player.name}</button>;
}

function resolvePlayer(player) {
  const exact = directory.find(({ id }) => id === player.id);
  if (exact) return exact;
  if (!player.name) return null;
  const { players } = findRecordPlayers(directory, player.name, 10);
  return players.find((entry) => entry.names.includes(player.name.toLowerCase())) || players[0] || null;
}

export default function PlayerProfile({ player, onBack }) {
  useEffect(() => {
    const close = (event) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        onBack();
      }
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [onBack]);
  const [remote, setRemote] = useState(null);
  useEffect(() => {
    if (!player.espnId) return undefined;
    let active = true;
    fetchPlayer(player.espnId, currentSeasonYear()).then(({ data }) => {
      if (active) setRemote({ id: player.espnId, name: data.name });
    }).catch(() => {});
    return () => { active = false; };
  }, [player.espnId]);
  const match = useMemo(() => resolvePlayer(
    player.espnId && remote?.id === player.espnId ? { name: remote.name } : player,
  ), [player, remote]);
  const { data: seasons, error: seasonError } = usePlayerArchive(match?.id, 'seasons');
  const { data: records } = usePlayerArchive(match?.id);
  const year = currentSeasonYear();
  const live = usePlayerStats(year);
  const livePlayer = live.data?.players?.find((entry) => entry.id === match?.id || entry.name === match?.name);
  const current = seasons?.find(([season]) => season === year);
  const metrics = index.metrics.filter(({ scopes }) => !scopes || scopes.includes('season'));
  const career = records?.career;
  const [highView, setHighView] = useState('game');

  return (
    <main className="full-player-profile">
      <button type="button" className="button button--ghost" onClick={onBack}>← Back</button>
      <header><p className="league-kicker">Player profile</p><h1>{match?.name || player.name || 'Player profile'}</h1></header>
      {!match ? <p>{player.espnId && !remote ? 'Looking up player…' : 'Historical stats are unavailable for this player.'}</p> : null}
      {match && !seasons && !seasonError ? <LoadingLabel>Loading player seasons…</LoadingLabel> : null}
      {seasonError ? <ErrorState title="Player seasons unavailable" compact /> : null}
      {livePlayer && !seasons ? <section><h2>Current season · {seasonLabelFor(year)}</h2><CurrentLine player={livePlayer} /></section> : null}
      {seasons ? (
        <>
          <section>
            <h2>Current season · {seasonLabelFor(year)}</h2>
            {livePlayer ? <CurrentLine player={livePlayer} /> : current ? <SeasonLine line={current} metrics={metrics} /> : <p>No current season archive entry.</p>}
          </section>
          <section>
            <h2>Career totals</h2>
            {career ? <div className="personal-table-wrap"><table className="personal-table">
              <thead><tr><th>Stat</th><th>Regular season</th><th>Playoffs</th></tr></thead>
              <tbody>
                <tr><th>Games</th><td>{career[0][0]}</td><td>{career[1][0]}</td></tr>
                {index.metrics.map(({ id, label, format, scopes }, position) => !scopes && (
                  <tr key={id}><th>{label}</th>{career.map(([games, values, partial], phase) =>
                    <td key={phase}>{formatPlayerRecord(values[position], format)}{partial.includes(position) ? '*' : ''}</td>)}</tr>
                ))}
              </tbody>
            </table></div> : <LoadingLabel>Loading career totals…</LoadingLabel>}
            <p>* Stat coverage is partial.</p>
          </section>
          <section aria-label="Career highs">
            <h2>Career highs</h2>
            <div className="profile-high-tabs" role="group" aria-label="Record type">
              {[
                ['game', 'Regular season game'],
                ['playoffGame', 'Playoff game'],
                ['season', 'Regular season total'],
                ['playoffRun', 'Full playoff run'],
              ].map(([id, label]) => (
                <button key={id} type="button" className="button button--ghost"
                  aria-pressed={highView === id} onClick={() => setHighView(id)}>{label}</button>
              ))}
            </div>
            {records?.[highView]?.[0]?.length ? (
              <div className="personal-table-wrap">
                <table className="personal-table">
                  <thead><tr><th>Stat</th><th>Career high</th><th>{highView.includes('Game') || highView === 'game' ? 'Game' : 'Season'}</th></tr></thead>
                  <tbody>
                    {index.metrics.map(({ id, label, format, scopes }, position) => {
                      if (scopes && !scopes.includes(highView)) return null;
                      const { value, detail } = getPlayerHigh(records, highView, position);
                      return <tr key={id}><th>{label}</th><td>{formatPlayerRecord(value, format)}</td><td>{detail || '—'}</td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p>No recorded highs for this category.</p>}
            <p>Shooting percentage highs require minimum attempts. PER and BPM season highs require 200 minutes.</p>
          </section>
          <section>
            <h2>Season by season</h2>
            {seasons.map((line) => <details key={line[0]} open={line[0] === year}>
              <summary>{seasonLabelFor(line[0])} · {line[1]} · {line[2]} GP</summary>
              <SeasonLine line={line} metrics={metrics} />
            </details>)}
          </section>
        </>
      ) : null}
      <p className="league-source-note">Career archive through {index.through}. Advanced season metrics appear where available.</p>
    </main>
  );
}

function CurrentLine({ player }) {
  const labels = {
    pts: 'Points', reb: 'Rebounds', ast: 'Assists', stl: 'Steals', blk: 'Blocks', tov: 'Turnovers',
    fgm: 'FG made', fga: 'FG attempted', tpm: '3PT made', tpa: '3PT attempted',
    ftm: 'FT made', fta: 'FT attempted', fgPct: 'FG%', tpPct: '3PT%', ftPct: 'FT%',
    tsPct: 'TS%', usgPct: 'USG%', per: 'PER', ws: 'Win shares', bpm: 'BPM', vorp: 'VORP',
  };
  const fields = [
    ['Games', player.games], ['Minutes', player.mpg],
    ...Object.entries(player.stats || {}).map(([key, value]) => [labels[key] || key, value]),
    ...Object.entries(player.advanced || {}).map(([key, value]) => [labels[key] || key, value]),
  ];
  return <div className="profile-stat-grid">{fields.map(([label, value]) => (
    <div key={label}><span>{label}</span><strong>{typeof value === 'number' ? value.toFixed(1) : '—'}</strong></div>
  ))}</div>;
}

function SeasonLine({ line, metrics }) {
  const [, team, games, minutes, values] = line;
  return (
    <div>
      <p>{team} · {games} GP · {formatPlayerRecord(minutes, 'decimal')} MPG</p>
      <div className="profile-stat-grid">
        {metrics.map(({ id, label, format }) => {
          const position = index.metrics.findIndex((metric) => metric.id === id);
          return <div key={id}><span>{label}</span><strong>{formatPlayerRecord(values[position], format)}</strong></div>;
        })}
      </div>
    </div>
  );
}
