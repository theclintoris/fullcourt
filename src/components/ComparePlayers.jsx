import { useId, useRef, useState } from 'react';
import { Plus, UsersRound, X } from 'lucide-react';
import { useComparisonArchives } from '../hooks/usePlayerArchive.js';
import { careerComparisonValue, formatPlayerRecord, getPlayerHigh, recordDateLabel } from '../lib/player-records.js';
import { seasonLabelFor } from '../lib/season.js';
import { LeagueHeader, SourceNote } from './LeagueChrome.jsx';
import {
  HIGH_VIEWS, PLAYER_ARCHIVE_DATE, PLAYER_METRICS, PlayerDirectory, RecordTabs, seasonSpan,
} from './PlayerRecordControls.jsx';
import { EmptyState, ErrorState, LoadingLabel } from './ui.jsx';

const VIEWS = [
  { id: 'records', label: 'Records' },
  { id: 'seasons', label: 'Season per game' },
  { id: 'career', label: 'Career stats' },
];
const CAREER_VIEWS = [
  { id: 'regular', label: 'Regular-season totals' },
  { id: 'regularAverage', label: 'Regular season per game' },
  { id: 'playoffs', label: 'Playoff totals' },
  { id: 'playoffAverage', label: 'Playoffs per game' },
];
const SEASON_METRICS = PLAYER_METRICS.filter(({ id }) => id !== 'gameScore');
const CAREER_METRICS = PLAYER_METRICS.filter(({ scopes }) => !scopes);
const MAX_PLAYERS = 5;
const INITIAL_SLOTS = [{ id: 1, player: null, year: null }, { id: 2, player: null, year: null }];

function PlayerSlot({ number, player, excludedIds, onSelect, onRemove }) {
  const [choosing, setChoosing] = useState(false);
  const choose = (next) => {
    onSelect(next);
    setChoosing(false);
  };

  return (
    <section className="compare-slot" aria-label={`Player ${number}`}>
      <div className="compare-slot-title">
        <div>
          <h2>{player?.name || `Player ${number}`}</h2>
          {player ? <p>{seasonSpan(player)}</p> : null}
        </div>
        <div className="compare-slot-actions">
          {player ? (
            <button
              type="button"
              className="compare-change"
              aria-label={choosing ? `Cancel changing player ${number}` : `Change player ${number}`}
              aria-expanded={choosing}
              onClick={() => setChoosing(!choosing)}
            >
              {choosing ? 'Cancel' : 'Change'}
            </button>
          ) : null}
          {onRemove ? (
            <button
              type="button"
              className="compare-change compare-remove"
              aria-label={`Remove player ${number}`}
              onClick={() => {
                onRemove();
                setChoosing(false);
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      {!player || choosing ? (
        <PlayerDirectory selected={player} excludedIds={excludedIds} onSelect={choose} label={`Search player ${number}`} />
      ) : null}
    </section>
  );
}

function ComparisonTable({ players, rows, seasons, seasonOptions, onSeasonChange }) {
  return (
    <div className="compare-stats">
      <table className="compare-table" aria-label="Player comparison">
        <thead>
          <tr>
            <th scope="col">Stat</th>
            {players.map((player, side) => (
              <th scope="col" key={player.id}>
                <span className="compare-column-name">{player.name}</span>
                {seasons ? (
                  <>
                    <select
                      aria-label={`${player.name} season`}
                      value={seasons[side]?.[0] ?? ''}
                      disabled={!seasonOptions[side].length}
                      onChange={(event) => onSeasonChange(side, Number(event.target.value))}
                    >
                      {!seasonOptions[side].length ? <option value="">No season data</option> : null}
                      {seasonOptions[side].map(([year]) => <option key={year} value={year}>{seasonLabelFor(year)}</option>)}
                    </select>
                    {seasons[side]?.[1] ? <small>{seasons[side][1]}</small> : null}
                  </>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, label, cells }) => (
            <tr key={id} data-stat={id}>
              <th scope="row">{label}</th>
              {cells.map(({ value, format, partial, detail }, side) => (
                <td key={players[side].id}>
                  <span className="compare-value personal-value">
                    {formatPlayerRecord(value, format)}
                    {partial ? <sup aria-label="partial coverage">*</sup> : null}
                  </span>
                  {detail ? <span className="compare-detail">{detail}</span> : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ComparePlayers() {
  const [slots, setSlots] = useState(INITIAL_SLOTS);
  const nextSlot = useRef(3);
  const [view, setView] = useState('records');
  const [recordView, setRecordView] = useState('game');
  const [careerView, setCareerView] = useState('regular');
  const tabId = useId();
  const dataset = view === 'seasons' ? 'seasons' : 'records';
  const selected = slots.filter(({ player }) => player);
  const players = selected.map(({ player }) => player);
  const playerIds = players.map(({ id }) => id);
  const { data: archives, loading, error } = useComparisonArchives(playerIds.length >= 2 ? playerIds : [], dataset);
  const ready = Boolean(archives);
  const seasons = ready && view === 'seasons'
    ? archives.map((lines, side) => lines.find(([year]) => year === selected[side].year) || lines[0])
    : null;

  const choose = (slotId, player) => {
    setSlots((current) => {
      if (current.some((slot) => slot.id !== slotId && slot.player?.id === player.id)) return current;
      return current.map((slot) => slot.id === slotId ? { ...slot, player, year: null } : slot);
    });
  };
  const addPlayer = () => {
    const id = nextSlot.current++;
    setSlots((current) => current.length < MAX_PLAYERS ? [...current, { id, player: null, year: null }] : current);
  };
  const removePlayer = (slotId) => {
    setSlots((current) => current.length > 2
      ? current.filter(({ id }) => id !== slotId)
      : current.map((slot) => slot.id === slotId ? { ...slot, player: null, year: null } : slot));
  };

  let rows = [];
  if (ready && view === 'records') {
    rows = PLAYER_METRICS.filter(({ scopes }) => !scopes || scopes.includes(recordView))
      .map(({ id, label, format, position }) => ({
        id, label, cells: archives.map((profile) => ({ ...getPlayerHigh(profile, recordView, position), format })),
      }));
  } else if (seasons) {
    rows = [
      { id: 'games', label: 'Games played', cells: seasons.map((line) => ({ value: line?.[2] })) },
      { id: 'min', label: 'Minutes per game', cells: seasons.map((line) => ({ value: line?.[3], format: 'decimal' })) },
      ...SEASON_METRICS.map(({ id, label, format, position }) => ({
        id, label,
        cells: seasons.map((line) => ({
          value: line?.[4][position], format: format === 'count' ? 'decimal' : format,
        })),
      })),
    ];
  } else if (ready) {
    const playoff = careerView.startsWith('playoff');
    const perGame = careerView.endsWith('Average');
    const careers = archives.map(({ career }) => career[Number(playoff)]);
    rows = [
      { id: 'games', label: 'Games played', cells: careers.map(([games]) => ({ value: games })) },
      ...CAREER_METRICS.map((metric) => ({
        ...metric, cells: careers.map((line) => careerComparisonValue(line, metric, perGame)),
      })),
    ];
  }

  return (
    <div className="league-page compare-page">
      <LeagueHeader
        title="Compare Players"
        actions={(
          <button type="button" className="compare-change compare-add" onClick={addPlayer} disabled={slots.length >= MAX_PLAYERS}>
            <Plus size={15} aria-hidden="true" />
            Add player
          </button>
        )}
      />
      <div className="compare-selectors">
        {slots.map(({ id, player }, position) => (
          <PlayerSlot
            key={id}
            number={position + 1}
            player={player}
            excludedIds={playerIds.filter((playerId) => playerId !== player?.id)}
            onSelect={(choice) => choose(id, choice)}
            onRemove={slots.length > 2 || player ? () => removePlayer(id) : null}
          />
        ))}
      </div>
      {players.length < 2 ? <EmptyState compact icon={UsersRound} title="Select at least two players to compare" /> : (
        <>
          <RecordTabs view={view} onView={setView} id={tabId} views={VIEWS} label="Player comparison views" />
          <div id={`${tabId}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${view}`} tabIndex={0}>
            {error ? <ErrorState compact title="Could not load the player comparison" description="Try selecting a different player or reopening Compare Players." /> : null}
            {loading ? <LoadingLabel>Loading player comparison…</LoadingLabel> : null}
            {ready ? (
              <>
                {view !== 'seasons' ? <div className="compare-options">
                  {view === 'records' ? (
                    <label>
                      Record type
                      <select value={recordView} onChange={(event) => setRecordView(event.target.value)}>
                        {HIGH_VIEWS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                      </select>
                    </label>
                  ) : null}
                  {view === 'career' ? (
                    <label>
                      Career split
                      <select value={careerView} onChange={(event) => setCareerView(event.target.value)}>
                        {CAREER_VIEWS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                      </select>
                    </label>
                  ) : null}
                </div> : null}
                <ComparisonTable
                  players={players}
                  rows={rows}
                  seasons={seasons}
                  seasonOptions={archives}
                  onSeasonChange={(side, year) => {
                    setSlots((current) => current.map((slot) => slot.id === selected[side].id ? { ...slot, year } : slot));
                  }}
                />
                {view === 'records' ? (
                  <p className="personal-qualifications">Shooting highs use the same minimum attempts as the Record Book.</p>
                ) : null}
                {view === 'career' ? (
                  <p className="personal-qualifications">
                    An asterisk marks partial coverage. Per-game averages require full coverage for that counting stat.
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        </>
      )}
      <SourceNote>NBA and BAA archive through {recordDateLabel(PLAYER_ARCHIVE_DATE)}. A dash marks an unavailable stat.</SourceNote>
    </div>
  );
}
