import { useId, useState } from 'react';
import { UserRound } from 'lucide-react';
import { usePlayerArchive } from '../hooks/usePlayerArchive.js';
import { formatPlayerRecord as formatValue, getPlayerHigh, recordDateLabel } from '../lib/player-records.js';
import { SourceNote } from './LeagueChrome.jsx';
import {
  HIGH_VIEWS, PLAYER_ARCHIVE_DATE, PLAYER_METRICS, PLAYER_PLAYOFF_THROUGH, PlayerDirectory, RecordTabs, seasonSpan,
} from './PlayerRecordControls.jsx';
import { EmptyState, ErrorState, LoadingLabel } from './ui.jsx';

const VIEWS = [...HIGH_VIEWS, { id: 'career', label: 'Career totals' }];
const CAREER_METRICS = PLAYER_METRICS.filter(({ scopes }) => !scopes);

function RecordHighs({ profile, view }) {
  const [contexts] = profile[view];
  const isGame = view === 'game' || view === 'playoffGame';
  const minimum = view === 'season' ? [100, 50] : [10, 5];
  if (!contexts.length) {
    return <EmptyState compact icon={UserRound} title="No recorded appearances in this view" />;
  }

  return (
    <>
      <div className="personal-table-wrap" role="region" tabIndex={0} aria-label="Personal records">
        <table className="personal-table">
          <thead>
            <tr><th scope="col">Stat</th><th scope="col">High</th><th scope="col">{isGame ? 'Game' : 'Season'}</th></tr>
          </thead>
          <tbody>
            {PLAYER_METRICS.filter(({ scopes }) => !scopes || scopes.includes(view)).map(({ id, label, format, position }) => {
              const { value, detail } = getPlayerHigh(profile, view, position);
              return (
                <tr key={id} data-stat={id}>
                  <th scope="row">{label}</th>
                  <td className="personal-value">{formatValue(value, format)}</td>
                  <td className="personal-context">{detail || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="personal-qualifications">
        Shooting highs require {minimum[0]} field goal attempts for FG% and eFG%, {minimum[1]} three-point or
        free throw attempts for 3P% or FT%, and {minimum[0]} weighted shooting attempts for TS%.
        {view === 'season' ? ' PER and BPM require 200 minutes in a completed season.' : ''} A dash means no qualifying
        record is available.
      </p>
    </>
  );
}

function CareerTotals({ career }) {
  const [[regularGames, regular, regularPartial], [playoffGames, playoffs, playoffPartial]] = career;
  const value = (stats, partial, position, format) => (
    <>
      {formatValue(stats[position], format)}
      {partial.includes(position) ? <sup aria-label="partial coverage">*</sup> : null}
    </>
  );

  return (
    <>
      <div className="personal-table-wrap" role="region" tabIndex={0} aria-label="Career totals">
        <table className="personal-table personal-table--career">
          <thead><tr><th scope="col">Stat</th><th scope="col">Regular season</th><th scope="col">Playoffs</th></tr></thead>
          <tbody>
            <tr><th scope="row">Games played</th><td>{formatValue(regularGames)}</td><td>{formatValue(playoffGames)}</td></tr>
            {CAREER_METRICS.map(({ id, label, format, position }) => (
              <tr key={id} data-stat={id}>
                <th scope="row">{label}</th>
                <td className="personal-value">{value(regular, regularPartial, position, format)}</td>
                <td className="personal-value">{value(playoffs, playoffPartial, position, format)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="personal-qualifications">
        Shooting rates use combined makes and attempts. An asterisk marks a stat recorded for only part of the player’s career.
      </p>
    </>
  );
}

function PersonalProfile({ player }) {
  const { data: profile, error } = usePlayerArchive(player.id);
  const [view, setView] = useState('game');
  const tabId = useId();

  return (
    <section className="personal-profile" aria-label={`${player.name} personal records`}>
      <header className="personal-profile-header">
        <h2>{player.name}</h2>
        <p>{seasonSpan(player)}</p>
      </header>
      {error ? <ErrorState compact title="Could not load this player’s records" description="Select another player or reopen the Record Book." /> : null}
      {!error && !profile ? <LoadingLabel>Loading personal records…</LoadingLabel> : null}
      {profile ? (
        <>
          <RecordTabs view={view} onView={setView} id={tabId} views={VIEWS} label="Personal record views" />
          <div id={`${tabId}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${view}`} tabIndex={0}>
            {view === 'career' ? <CareerTotals career={profile.career} /> : <RecordHighs profile={profile} view={view} />}
          </div>
        </>
      ) : null}
    </section>
  );
}

export default function PersonalRecords() {
  const [selected, setSelected] = useState(null);
  return (
    <>
      <div className="personal-layout">
        <PlayerDirectory selected={selected} onSelect={setSelected} />
        {selected ? <PersonalProfile key={selected.id} player={selected} /> : (
          <EmptyState
            icon={UserRound}
            title="Select a player"
            description="Find personal game highs, season records, playoff records and career totals."
          />
        )}
      </div>
      <SourceNote>
        Available NBA and BAA box scores through {recordDateLabel(PLAYER_ARCHIVE_DATE)}. Playoff runs cover completed postseasons
        through {PLAYER_PLAYOFF_THROUGH}. Play-in and NBA Cup final games are excluded.
      </SourceNote>
    </>
  );
}
