import { useEffect, useState } from 'react';
import archive from '../data/statistical-outliers/index.json';
import { ALL_TIME } from '../lib/stat-groups.js';
import { formatDecimal, formatNumber } from '../lib/format.js';
import { recordDateLabel } from '../lib/player-records.js';
import { seasonLabelFor } from '../lib/season.js';
import { LeagueHeader, SeasonSelect, SourceNote } from './LeagueChrome.jsx';
import { ErrorState, LoadingLabel, SegmentedControl } from './ui.jsx';
import { PlayerLink } from './PlayerProfile.jsx';
import '../styles/statistical-outliers.css';

const boards = import.meta.glob('../data/statistical-outliers/{all-time,[0-9]*}.json', { import: 'default' });
const SEASON_SCOPE = { value: ALL_TIME, label: 'All Time' };
const PHASES = [{ id: 0, label: 'Regular season' }, { id: 1, label: 'Playoffs' }];
const RANK_LABELS = {
  high: 'Highest game stat',
  season: 'Most above season average',
  career: 'Most above career average',
};

function Average({ label, value, game }) {
  const change = value === null ? null : game - value;
  const displayed = change === null ? null : Number(change.toFixed(1));
  return (
    <div className="outlier-stat">
      <span>{label}</span>
      <strong>{formatDecimal(value)}</strong>
      {displayed !== null ? (
        <span className={displayed > 0 ? 'outlier-positive' : undefined}>
          {displayed > 0 ? '+' : ''}{formatDecimal(displayed)} in game
        </span>
      ) : null}
    </div>
  );
}

function GameRow({ entry, rank }) {
  const [player, date, team, opponent, value, season, career, year] = entry;
  return (
    <li className="outlier-row">
      <span className="outlier-rank">{rank}</span>
      <div className="outlier-player">
        <strong><PlayerLink player={{ name: player }} /></strong>
        <span>{[team, opponent].filter(Boolean).join(' vs. ')}</span>
        <span>{recordDateLabel(date)} · {seasonLabelFor(year)}</span>
      </div>
      <div className="outlier-numbers">
        <div className="outlier-stat outlier-stat--game">
          <span>Game</span>
          <strong>{formatNumber(value)}</strong>
        </div>
        <Average label="Season avg." value={season} game={value} />
        <Average label="Career avg." value={career} game={value} />
      </div>
    </li>
  );
}

export default function StatisticalOutliers() {
  const [seasonYear, setSeasonYear] = useState(ALL_TIME);
  const [phase, setPhase] = useState(0);
  const [metric, setMetric] = useState(0);
  const [ranking, setRanking] = useState(0);
  const [loaded, setLoaded] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    boards[`../data/statistical-outliers/${seasonYear}.json`]().then(
      (data) => { if (active) setLoaded({ seasonYear, data }); },
      (error) => { if (active) setLoaded({ seasonYear, error }); },
    );
    return () => { active = false; };
  }, [seasonYear, retry]);

  const result = loaded?.seasonYear === seasonYear ? loaded : null;
  const leaderboard = result?.data?.[phase]?.[metric]?.[ranking] ?? [];
  const scope = seasonYear === ALL_TIME ? 'All Time' : seasonLabelFor(seasonYear);
  const stat = archive.metrics[metric][1];

  return (
    <div className="league-page outliers-page">
      <LeagueHeader eyebrow="NBA · GAME PERFORMANCES" title="Statistical Outliers"
        description="Compare a player's biggest games with their season and career averages."
        actions={<SeasonSelect value={seasonYear} onChange={setSeasonYear} options={archive.years} extraOption={SEASON_SCOPE} />} />
      <div className="outliers-controls">
        <SegmentedControl options={PHASES} value={phase} onChange={setPhase} ariaLabel="Game type" />
        <div className="outliers-selects">
          <label>Stat
            <select value={metric} onChange={(event) => setMetric(Number(event.target.value))}>
              {archive.metrics.map(([id, label], index) => <option key={id} value={index}>{label}</option>)}
            </select>
          </label>
          <label>Rank by
            <select value={ranking} onChange={(event) => setRanking(Number(event.target.value))}>
              {archive.rankings.map((id, index) => <option key={id} value={index}>{RANK_LABELS[id]}</option>)}
            </select>
          </label>
        </div>
      </div>
      <section className="outliers-results" aria-label={`${scope} ${stat.toLowerCase()} outliers`}>
        <header aria-live="polite">
          <h2>{stat} <span>· {scope}</span></h2>
          {leaderboard.length ? <p>Top {leaderboard.length} games</p> : null}
        </header>
        {!result ? <LoadingLabel>Loading game performances…</LoadingLabel> : null}
        {result?.error ? <ErrorState error={result.error} onRetry={() => {
          setLoaded(null);
          setRetry((count) => count + 1);
        }} /> : null}
        {result?.data && !leaderboard.length ? (
          <p className="outliers-empty">No qualifying games in the archive for these filters.</p>
        ) : null}
        {leaderboard.length ? (
          <ol>
            {leaderboard.map((entry, index) => <GameRow key={JSON.stringify(entry.slice(0, 4))} entry={entry} rank={index + 1} />)}
          </ol>
        ) : null}
      </section>
      <SourceNote>
        Game archive through {recordDateLabel(archive.through)}. Averages use games with the stat recorded,
        within the selected game type, and include the featured game.
      </SourceNote>
    </div>
  );
}
