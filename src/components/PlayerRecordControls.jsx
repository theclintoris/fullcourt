import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import index from '../data/player-records-index.json';
import { findRecordPlayers, formatPlayerRecord as formatValue, indexPlayerNames } from '../lib/player-records.js';
import { seasonLabelFor } from '../lib/season.js';

const PLAYERS = indexPlayerNames(index.players);
const NO_EXCLUSIONS = [];
const SUGGESTED = ['jamesle01', 'jordami01', 'curryst01', 'bryanko01', 'chambwi01', 'doncilu01']
  .map((id) => PLAYERS.find((player) => player.id === id)).filter(Boolean);

export const PLAYER_METRICS = index.metrics.map((metric, position) => ({ ...metric, position }));
export const PLAYER_ARCHIVE_DATE = index.through;
export const PLAYER_PLAYOFF_THROUGH = index.completed;
export const HIGH_VIEWS = [
  { id: 'game', label: 'Game highs' },
  { id: 'playoffGame', label: 'Playoff game highs' },
  { id: 'season', label: 'Season highs' },
  { id: 'playoffRun', label: 'Playoff run highs' },
];

export function seasonSpan({ first, last }) {
  return first === last ? seasonLabelFor(first) : `${seasonLabelFor(first)} to ${seasonLabelFor(last)}`;
}

export function PlayerDirectory({ selected, onSelect, excludedIds = NO_EXCLUSIONS, label = 'Search NBA players' }) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(true);
  const { players, total } = useMemo(() => findRecordPlayers(PLAYERS, query, 25, excludedIds), [query, excludedIds]);
  const hasQuery = Boolean(query.trim());
  const list = hasQuery ? players : SUGGESTED.filter(({ id }) => !excludedIds.includes(id));
  const select = (player) => {
    onSelect(player);
    setExpanded(false);
  };

  return (
    <aside className="personal-directory" aria-label="Player directory">
      <form onSubmit={(event) => {
        event.preventDefault();
        if (list[0]) select(list[0]);
      }}>
        <label className="stats-search personal-player-search">
          <Search size={17} aria-hidden="true" />
          <input
            aria-label={label}
            type="search"
            placeholder="Search NBA players"
            value={query}
            onFocus={() => setExpanded(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setExpanded(true);
            }}
          />
        </label>
      </form>
      <div className={`personal-match-panel${expanded ? '' : ' personal-match-panel--collapsed'}`}>
        <p className="personal-match-label" role="status">
          {hasQuery
            ? (total > list.length ? `${list.length} of ${formatValue(total)} matches` : `${total} ${total === 1 ? 'match' : 'matches'}`)
            : 'Suggested players'}
        </p>
        {list.length ? (
          <ul className="personal-player-list">
            {list.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  aria-pressed={player.id === selected?.id}
                  onClick={() => select(player)}
                >
                  <span><strong>{player.name}</strong><small>{seasonSpan(player)}</small></span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </aside>
  );
}

export function RecordTabs({ view, onView, id, views, label }) {
  const moveFocus = (event, position) => {
    const last = views.length - 1;
    const destination = {
      ArrowLeft: position === 0 ? last : position - 1,
      ArrowRight: position === last ? 0 : position + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    const next = views[destination].id;
    onView(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };

  return (
    <div className="personal-tabs" role="tablist" aria-label={label}>
      {views.map(({ id: key, label }, position) => (
        <button
          key={key}
          id={`${id}-${key}`}
          type="button"
          role="tab"
          aria-controls={`${id}-panel`}
          aria-selected={key === view}
          tabIndex={key === view ? 0 : -1}
          onClick={() => onView(key)}
          onKeyDown={(event) => moveFocus(event, position)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
