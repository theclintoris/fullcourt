import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_GROUP_FILTERS,
  buildGroupCsv,
  buildGroupFilterPresets,
  computeTupleFantasyTotal,
  countActiveGroupFilters,
  extractEspnAthleteId,
  matchesGroupCombinedFilters,
  matchesGroupPlayerFilters,
  resolveGroupPlayer,
} from '../src/lib/group-filters.js';
import { rankGroups } from '../src/lib/stat-groups.js';

test('extractEspnAthleteId parses ESPN uids and ignores BBR ids', () => {
  assert.equal(extractEspnAthleteId('s:40~l:46~a:5104157'), '5104157');
  assert.equal(extractEspnAthleteId('5104157'), '5104157');
  assert.equal(extractEspnAthleteId('doncilu01'), null);
});

test('resolveGroupPlayer computes FPTS, stocks, per36, per100, and period overrides', () => {
  const row = ['s:40~l:46~a:1', 'Star One', 10, 300, 100, 50, 20, 10, 30, 100, 70, 20, 20, 80, 20];
  assert.equal(computeTupleFantasyTotal(row), 580);

  const enriched = {
    mpg: 30,
    stats: { fga: 20, tpa: 8, fta: 8, fgPct: 50, tpPct: 37.5, ftPct: 87.5, efgPct: 57.5, tsPct: 63.8 },
    advanced: { tsPct: 63.8, usgPct: 32.0, per: 28.0, bpm: 8.1, ws: 4.2 },
    gameScore: 25.0,
    per100: { pts: 48.0 },
  };

  const fptsPg = resolveGroupPlayer(row, { category: { id: 'fpts' }, mode: 'per-game', enriched });
  assert.equal(fptsPg.value, 58);

  const stocksTotals = resolveGroupPlayer(row, { category: { id: 'stocks' }, mode: 'totals', enriched });
  assert.equal(stocksTotals.value, 30);

  const ptsPer36 = resolveGroupPlayer(row, { category: { id: 'pts', column: 3 }, mode: 'per36', enriched });
  assert.equal(ptsPer36.value, 36);

  const ptsPer100 = resolveGroupPlayer(row, { category: { id: 'pts', column: 3 }, mode: 'per100', enriched, teamPace: 100 });
  assert.equal(ptsPer100.value, 48);

  const periodStat = {
    games: 5,
    mpg: 32,
    playedWinPct: 80,
    stats: { pts: 24, reb: 8, ast: 6, stl: 2, blk: 1, tpm: 2, tov: 2, fgm: 9, fga: 18, ftm: 4, fta: 4, fgPct: 50, tpPct: 40, ftPct: 100 },
    advanced: { tsPct: 60.7 },
  };
  const periodPlayer = resolveGroupPlayer(row, {
    category: { id: 'pts', column: 3 },
    mode: 'totals',
    periodStat,
    isSubPeriod: true,
  });
  assert.equal(periodPlayer.games, 5);
  assert.equal(periodPlayer.value, 120);
  assert.equal(periodPlayer.playedWinPct, 80);
});

test('rankGroups supports per-player filters, combined thresholds, and average categories', () => {
  const teams = [
    ['AAA', 'Team A', 'aaa', [
      ['1', 'Alpha', 10, 300, 60, 50, 15, 5, 20, 100, 80, 20, 10, 50, 20],
      ['2', 'Beta', 10, 220, 50, 40, 15, 5, 20, 80, 40, 15, 10, 40, 20],
      ['3', 'Gamma', 10, 100, 20, 10, 5, 0, 5, 40, 15, 10, 5, 15, 10],
    ]],
  ];

  const filters = { ...EMPTY_GROUP_FILTERS, minPts: '20', minStocks: '2' };
  assert.equal(countActiveGroupFilters(filters), 2);
  const results = rankGroups(teams, {
    size: 2,
    category: { id: 'pts', column: 3 },
    mode: 'per-game',
    minimumGames: 5,
    bestPerTeam: true,
    selectedTeams: [],
    playerNames: [],
    resolvePlayer: (row, ctx) => resolveGroupPlayer(row, ctx),
    playerFilter: (p) => matchesGroupPlayerFilters(p, filters),
    combinedFilter: (c) => matchesGroupCombinedFilters(c, { minCombined: '50' }),
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].combined, 52);

  const avgResults = rankGroups(teams, {
    size: 2,
    category: { id: 'playedWinPct', isAverage: true },
    mode: 'per-game',
    minimumGames: 1,
    bestPerTeam: true,
    selectedTeams: [],
    playerNames: [],
    isAverage: true,
    resolvePlayer: (row) => ({
      id: row[0],
      name: row[1],
      games: row[2],
      value: row[0] === '1' ? 80 : row[0] === '2' ? 60 : 40,
    }),
  });
  assert.equal(avgResults[0].combined, 70);

  assert.ok(buildGroupFilterPresets(5, teams, { hasEnriched: true, hasAdvanced: true }).some((p) => p.id === 'plusBpm'));
  const csv = buildGroupCsv(results, { allTime: false, formatValue: (v) => v.toFixed(1) });
  assert.match(csv, /Rank,Team,Player 1,Player 2,Combined/);
  assert.match(csv, /Team A/);
});
