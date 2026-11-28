import { useState } from 'react';
import archive from '../data/nba-history.json';
import { seasonLabelFor } from '../lib/season.js';
import { LeagueHeader, SourceNote } from './LeagueChrome.jsx';

const NEWEST_FIRST = [...archive.seasons].sort((a, b) => b.year - a.year);
const BY_YEAR = new Map(archive.seasons.map((season) => [season.year, season]));

function TitleCard({ label, team, mvp, detail, awardLabel }) {
  return (
    <section className="season-panel title-history-card">
      <p className="league-eyebrow">{label}</p>
      <h2>{team}</h2>
      {detail ? <p className="season-muted">{detail}</p> : null}
      <p><strong>{awardLabel}</strong><span>{mvp?.join(' · ') || 'Award not yet introduced'}</span></p>
    </section>
  );
}

function SeasonIndex({ seasons, selected, onSelect, newestFirst, onSort }) {
  return (
    <details className="season-panel season-history-index">
      <summary>All seasons</summary>
      <table className="season-table history-index-table" aria-label="All NBA seasons">
        <thead>
          <tr>
            <th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'}>
              <button type="button" onClick={onSort}>Year {newestFirst ? '↓' : '↑'}</button>
            </th>
            <th scope="col">Champion</th>
            <th scope="col">Season MVP</th>
          </tr>
        </thead>
        <tbody>
          {seasons.map(({ year, champion, awards }) => (
            <tr key={year}>
              <th scope="row">
                <button type="button" aria-pressed={year === selected} onClick={() => onSelect(year)}>
                  {seasonLabelFor(year)}
                </button>
              </th>
              <td>{champion}</td>
              <td>{awards.mvp?.join(' · ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default function NbaHistory() {
  const [year, setYear] = useState(NEWEST_FIRST[0].year);
  const [newestFirst, setNewestFirst] = useState(true);
  const seasons = newestFirst ? NEWEST_FIRST : archive.seasons;
  const season = BY_YEAR.get(year);
  const selectFromIndex = (nextYear) => {
    setYear(nextYear);
    document.getElementById('nba-history-season')?.focus();
  };
  return (
    <div className="league-page nba-history-page">
      <LeagueHeader title="NBA History" description="Champions, award winners and statistical leaders by season." />
      <div className="season-page-toolbar history-toolbar">
        <label>
          Season
          <select id="nba-history-season" value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {seasons.map(({ year: option }) => <option key={option} value={option}>{seasonLabelFor(option)}</option>)}
          </select>
        </label>
        <label>
          Sort by year
          <select value={newestFirst ? 'newest' : 'oldest'} onChange={(event) => setNewestFirst(event.target.value === 'newest')}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>

      <div className="season-card-grid">
        <TitleCard label="NBA champion" team={season.champion}
          detail={`Defeated ${season.runnerUp} · ${season.result}`} mvp={season.finalsMvp} awardLabel="Finals MVP" />
        {season.east ? (
          <>
            <TitleCard label="Eastern Conference champion" team={season.east} mvp={season.eastMvp} awardLabel="Conference Finals MVP" />
            <TitleCard label="Western Conference champion" team={season.west} mvp={season.westMvp} awardLabel="Conference Finals MVP" />
          </>
        ) : (
          <p className="season-muted history-era-note">The Eastern and Western Conferences began in 1970–71.</p>
        )}
      </div>

      <div className="history-detail-grid">
        <section className="season-panel">
          <h2>Season awards</h2>
          <dl className="history-awards">
            {archive.awards.filter(([key]) => key === 'mvp' || season.awards[key]).map(([key, name]) => (
              <div key={key}><dt>{name}</dt><dd>{season.awards[key]?.join(' · ') || 'Award not yet introduced'}</dd></div>
            ))}
          </dl>
        </section>
        <section className="season-panel">
          <h2>Regular-season stat leaders</h2>
          <table className="season-table history-leaders-table" aria-label="Regular-season stat leaders">
            <thead><tr><th scope="col">Stat</th><th scope="col">Leader</th><th scope="col">Value</th></tr></thead>
            <tbody>
              {season.leaders.map(([label, value, unit, winners]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{winners.join(' · ')}</td>
                  <td><strong>{value}</strong>{unit ? <small>{unit}</small> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <SeasonIndex seasons={seasons} selected={year} onSelect={selectFromIndex} newestFirst={newestFirst}
        onSort={() => setNewestFirst((current) => !current)} />
      <SourceNote>
        Completed BAA and NBA seasons through 2025–26. Awards, Finals results and official leaders come from the NBA
        Guide. Field goals made, free throws made, three-pointers made and turnovers use player season totals.
      </SourceNote>
    </div>
  );
}
