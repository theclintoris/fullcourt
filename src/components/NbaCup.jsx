import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import cupHistory from '../data/nba-cup-history.json';
import snapshot from '../data/nba-cup-snapshot.json';
import { useCupKnockout, useCupStandings } from '../hooks/useLeagueData.js';
import { formatSigned, formatTipTime } from '../lib/format.js';
import { LeagueHeader, SourceNote } from './LeagueChrome.jsx';
import { ErrorState, LoadingLabel, TeamLogo } from './ui.jsx';

const VIEWS = [
  ['groups', 'Group standings'],
  ['knockout', 'Knockout rounds'],
  ['history', 'Cup history'],
];

const updatedAt = new Intl.DateTimeFormat('en-NZ', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Pacific/Auckland',
});

function GroupStandings({ group }) {
  return (
    <section className="season-panel">
      <h2>{group.name}</h2>
      <table className="season-table cup-table" aria-label={group.name}>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col">W</th>
            <th scope="col">L</th>
            <th scope="col">PCT</th>
            <th scope="col"><abbr title="Points scored">PF</abbr></th>
            <th scope="col"><abbr title="Points allowed">PA</abbr></th>
            <th scope="col"><abbr title="Point differential">DIFF</abbr></th>
          </tr>
        </thead>
        <tbody>
          {group.teams.map((team) => (
            <tr key={team.abbreviation}>
              <th scope="row">
                <span className="cup-team"><TeamLogo team={team} size={24} />{team.displayName}</span>
                {team.status ? <small className={team.status === 'Eliminated' ? '' : 'cup-qualified'}>{team.status}</small> : null}
              </th>
              <td>{team.wins}</td>
              <td>{team.losses}</td>
              <td>{team.winPct?.toFixed(3) ?? '—'}</td>
              <td>{team.pointsFor ?? '—'}</td>
              <td>{team.pointsAgainst ?? '—'}</td>
              <td>{team.differential == null ? '—' : formatSigned(team.differential)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function calendarDate(date) {
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;
  return new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
}

function KnockoutRounds({ year }) {
  const { data, loading, error, refresh } = useCupKnockout(year);
  if (loading) return <LoadingLabel>Loading the knockout rounds…</LoadingLabel>;
  if (error) return <ErrorState compact title="Could not load knockout games" onRetry={refresh} />;
  if (!data?.length) return <p className="season-muted">Knockout fixtures aren’t available for this edition yet.</p>;

  return (
    <div className="season-card-grid">
      {data.map(({ name, dates, games, incomplete }) => (
        <section key={name} className="season-panel">
          <h2>{name}</h2>
          <p className="season-muted">{dates.map(calendarDate).join(' / ')} US dates</p>
          {games.map((game) => (
            <div className="cup-knockout-game" key={game.id}>
              <p className="season-muted">{game.status.state === 'pre'
                ? (game.timeValid === false ? null : formatTipTime(game)) || 'Time to be confirmed'
                : game.status.shortDetail}</p>
              {[game.away, game.home].map((team, index) => (
                <div key={index} className="cup-match-team">
                  <span className="cup-team"><TeamLogo team={team} size={22} />{team.displayName || 'TBD'}</span>
                  <strong>{team.score ?? '—'}</strong>
                </div>
              ))}
            </div>
          ))}
          {!games.length ? <p className="season-muted">{incomplete ? 'Game feed unavailable.' : 'Matchups to be confirmed.'}</p> : null}
        </section>
      ))}
    </div>
  );
}

function CupHistory() {
  return (
    <div className="season-card-grid">
      {cupHistory.map(({ year, champion, runnerUp, score, mvp, team }) => (
        <article key={year} className="season-panel cup-history-card">
          <p className="league-eyebrow">{year} NBA Cup</p>
          <h2>{champion}</h2>
          <p className="season-muted">Defeated {runnerUp} · {score}</p>
          <p className="cup-mvp"><strong>Cup MVP</strong><span>{mvp}</span></p>
          <details>
            <summary>All-Tournament Team</summary>
            <ul>{team.map((player) => <li key={player}>{player}</li>)}</ul>
          </details>
        </article>
      ))}
    </div>
  );
}

export default function NbaCup() {
  const [view, setView] = useState('groups');
  const { data, meta, refreshing, error, refresh } = useCupStandings();
  const cup = data || snapshot;
  let status = `Bundled standings · ${updatedAt.format(new Date(snapshot.capturedAt))}`;
  if (data) status = `${meta?.stale || error ? 'Last available standings' : 'Updated'} · ${updatedAt.format(new Date(meta?.fetchedAt))}`;
  else if (!error) status = 'Checking for live standings…';
  return (
    <div className="league-page nba-cup-page">
      <LeagueHeader
        title="NBA Cup"
        description="Group play, knockout matchups and winners from every completed edition."
      />
      <div className="season-view-control" role="group" aria-label="NBA Cup views">
        {VIEWS.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>
      {view === 'groups' ? (
        <>
          <div className="season-page-toolbar">
            <p className="season-muted" role="status">{cup.season} · {status}</p>
            <button type="button" className="compare-change" onClick={refresh} disabled={refreshing}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </div>
          <div className="cup-group-grid">
            {cup.groups.map((group) => <GroupStandings key={group.name} group={group} />)}
          </div>
        </>
      ) : view === 'knockout' ? <KnockoutRounds year={cup.year} /> : <CupHistory />}
      <SourceNote>Group standings and game scores from ESPN. Tournament results and awards from the NBA.</SourceNote>
    </div>
  );
}
