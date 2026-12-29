import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_PLAYER_FILTERS,
  buildFilterPresets,
  computeFantasyScore,
  computeGameScore,
  countActiveStatFilters,
  filterPlayers,
  getActiveFilterChips,
  qualifiedMinGames,
  withDerivedPlayerStats,
} from '../src/lib/player-filters.js';

const PLAYERS = [
  {
    id: '1',
    name: 'Alpha Star',
    team: 'LAL',
    teamLabel: 'LAL',
    position: 'G',
    games: 30,
    mpg: 35.2,
    stats: { pts: 31.0, reb: 6.2, ast: 8.4, stl: 1.7, blk: 0.4, tov: 3.8, fgPct: 50.5, tpPct: 41.2, ftPct: 91.0, tpa: 8.5, tsPct: 63.1 },
    advanced: { tsPct: 63.1, usgPct: 35.0, per: 28.4, bpm: 8.5, ws: 5.1 },
  },
  {
    id: '2',
    name: 'Beta Big',
    team: 'SAS',
    teamLabel: 'SAS',
    position: 'C',
    games: 28,
    mpg: 31.0,
    stats: { pts: 24.5, reb: 12.1, ast: 3.2, stl: 0.9, blk: 3.4, tov: 2.1, fgPct: 54.0, tpPct: 36.0, ftPct: 82.0, tpa: 4.5, tsPct: 61.5 },
    advanced: { tsPct: 61.5, usgPct: 29.0, per: null, bpm: null, ws: null },
  },
  {
    id: '3',
    name: 'Gamma Bench',
    team: 'BOS',
    teamLabel: 'BOS',
    position: 'F',
    games: 4,
    mpg: 8.5,
    stats: { pts: 5.0, reb: 2.0, ast: 0.5, stl: 0.2, blk: 0.1, tov: 0.8, fgPct: 60.0, tpPct: 50.0, ftPct: 100.0, tpa: 0.5, tsPct: 66.0 },
    advanced: { tsPct: 66.0, usgPct: 15.0, per: null, bpm: null, ws: null },
  },
];

test('qualifiedMinGames scales to 70% of max games played', () => {
  assert.equal(qualifiedMinGames(PLAYERS), 21);
  assert.equal(qualifiedMinGames([]), 20);
  const presets = buildFilterPresets(PLAYERS);
  assert.ok(presets.some((preset) => preset.id === 'qualified' && preset.values.minGp === '21'));
});

test('filterPlayers enforces GP, counting, shooting, turnover cap, and null advanced exclusions', () => {
  assert.deepEqual(
    filterPlayers(PLAYERS, { filters: { ...EMPTY_PLAYER_FILTERS, minGp: '15' } }).map((p) => p.id),
    ['1', '2'],
  );
  assert.deepEqual(
    filterPlayers(PLAYERS, { filters: { ...EMPTY_PLAYER_FILTERS, minPts: '20', minAst: '6' } }).map((p) => p.id),
    ['1'],
  );
  assert.deepEqual(
    filterPlayers(PLAYERS, { filters: { ...EMPTY_PLAYER_FILTERS, minFgPct: '50', minTpPct: '40', minFtPct: '90', minTpa: '2' } }).map((p) => p.id),
    ['1'],
  );
  assert.deepEqual(
    filterPlayers(PLAYERS, { filters: { ...EMPTY_PLAYER_FILTERS, maxTov: '2.5', minReb: '8' } }).map((p) => p.id),
    ['2'],
  );
  assert.deepEqual(
    filterPlayers(PLAYERS, { filters: { ...EMPTY_PLAYER_FILTERS, minPer: '20' } }).map((p) => p.id),
    ['1'],
  );
  assert.deepEqual(
    filterPlayers(PLAYERS, { search: 'big', teamFilter: 'SAS', positionFilter: 'C', filters: { minBlk: '3' } }).map((p) => p.id),
    ['2'],
  );
});

test('filter chips and counts reflect active numeric bounds', () => {
  const filters = { ...EMPTY_PLAYER_FILTERS, minGp: '20', maxTov: '3', minTsPct: '60' };
  assert.equal(countActiveStatFilters(filters), 3);
  assert.deepEqual(
    getActiveFilterChips(filters).map((chip) => chip.text),
    ['GP ≥ 20', 'TOV ≤ 3', 'TS% ≥ 60%'],
  );
});

test('computeFantasyScore and computeGameScore match app formulas and handle missing ORB/DRB splits', () => {
  const exactPlayer = {
    stats: {
      pts: 30, fgm: 10, fga: 20, ftm: 7, fta: 8, tpm: 3,
      oreb: 2, dreb: 8, reb: 10, ast: 8, stl: 2, blk: 1, pf: 2, tov: 3,
    },
  };
  assert.equal(computeFantasyScore(exactPlayer), 61.5);
  assert.equal(computeGameScore(exactPlayer), 27.9);

  const espnLikePlayer = {
    stats: {
      pts: 30, fgm: 10, fga: 20, ftm: 7, fta: 8, tpm: 3,
      oreb: null, dreb: null, reb: 10, ast: 8, stl: 2, blk: 1, pf: 2, tov: 3,
    },
  };
  assert.equal(computeGameScore(espnLikePlayer), 28.1);

  const enriched = withDerivedPlayerStats(espnLikePlayer);
  assert.equal(enriched.fantasyScore, 61.5);
  assert.equal(enriched.gameScore, 28.1);
  assert.deepEqual(
    filterPlayers([enriched], { filters: { ...EMPTY_PLAYER_FILTERS, minFpts: '60', minGmSc: '27' } }).length,
    1,
  );
  assert.equal(computeFantasyScore({ stats: { pts: null } }), null);
  assert.equal(computeGameScore({ stats: { pts: null } }), null);
});
