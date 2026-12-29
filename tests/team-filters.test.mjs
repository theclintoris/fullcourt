import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_TEAM_FILTERS,
  TEAM_STAT_MODES,
  buildTeamCsv,
  buildTeamFilterPresets,
  countActiveTeamFilters,
  filterTeams,
  getActiveTeamFilterChips,
  summarizeTeamCohort,
} from '../src/lib/team-filters.js';

const TEAMS = [
  {
    abbreviation: 'SAS',
    displayName: 'San Antonio Spurs',
    confName: 'West',
    divisionName: 'Southwest',
    wins: 24,
    losses: 6,
    winPct: 0.8,
    ppg: 118.4,
    oppPpg: 108.2,
    diff: 10.2,
    ortg: 118.5,
    drtg: 108.3,
    netRtg: 10.2,
    pace: 100.1,
    pythWinPct: 79.5,
    luck: 0.5,
    tsPct: 60.2,
    efgPct: 57.1,
    threePtAr: 42.0,
    ftr: 26.5,
    tovPct: 12.1,
    orbPct: 28.0,
    drbPct: 74.5,
    oppEfgPct: 51.0,
    oppTovPct: 14.2,
    oppFtr: 22.0,
    astPct: 64.0,
    astToRatio: 2.3,
    stocks: 15.2,
    ptsPerShot: 1.35,
    stats: { fgPct: 49.0, tpPct: 38.2, ftPct: 81.0, tpa: 37.5, ast: 28.1, tov: 12.2, stl: 8.5, blk: 6.7 },
  },
  {
    abbreviation: 'BOS',
    displayName: 'Boston Celtics',
    confName: 'East',
    divisionName: 'Atlantic',
    wins: 14,
    losses: 16,
    winPct: 0.467,
    ppg: 111.0,
    oppPpg: 114.5,
    diff: -3.5,
    ortg: 111.5,
    drtg: 115.0,
    netRtg: -3.5,
    pace: 98.0,
    pythWinPct: 40.5,
    luck: 6.2,
    tsPct: 55.4,
    efgPct: 52.0,
    threePtAr: 48.0,
    ftr: 19.0,
    tovPct: 14.5,
    orbPct: 22.0,
    drbPct: 70.0,
    oppEfgPct: 55.0,
    oppTovPct: 11.8,
    oppFtr: 25.0,
    astPct: 55.0,
    astToRatio: 1.6,
    stocks: 11.0,
    ptsPerShot: 1.22,
    stats: { fgPct: 45.0, tpPct: 34.0, ftPct: 77.0, tpa: 43.0, ast: 23.0, tov: 14.4, stl: 6.5, blk: 4.5 },
  },
];

test('filterTeams filters by conference, division, search, and advanced numeric bounds', () => {
  assert.ok(TEAM_STAT_MODES.some((m) => m.id === 'fourFactors'));
  assert.deepEqual(filterTeams(TEAMS, { conference: 'West' }).map((t) => t.abbreviation), ['SAS']);
  assert.deepEqual(filterTeams(TEAMS, { division: 'Atlantic' }).map((t) => t.abbreviation), ['BOS']);
  assert.deepEqual(filterTeams(TEAMS, { search: 'spurs' }).map((t) => t.abbreviation), ['SAS']);

  const filters = {
    ...EMPTY_TEAM_FILTERS,
    minOrtg: '115',
    maxDrtg: '111',
    maxTovPct: '13',
    minOrbPct: '26',
  };
  assert.equal(countActiveTeamFilters(filters), 4);
  assert.deepEqual(getActiveTeamFilterChips(filters).map((c) => c.id), ['minOrtg', 'maxDrtg', 'maxTovPct', 'minOrbPct']);
  assert.deepEqual(filterTeams(TEAMS, { filters }).map((t) => t.abbreviation), ['SAS']);
});

test('team presets respect sub-period availability and CSV/cohort summarize properly', () => {
  assert.ok(buildTeamFilterPresets({ isSubPeriod: false }).some((p) => p.id === 'contenders'));
  assert.equal(buildTeamFilterPresets({ isSubPeriod: true }).some((p) => p.id === 'contenders'), false);

  const summary = summarizeTeamCohort(TEAMS);
  assert.equal(summary.count, 2);
  assert.equal(summary.ppg, 114.7);
  assert.equal(summary.netRtg, 3.4);

  const csv = buildTeamCsv(TEAMS, [
    { id: 'displayName', label: 'Team', accessor: (t) => t.displayName },
    { id: 'netRtg', label: 'NET', accessor: (t) => t.netRtg },
  ]);
  assert.equal(csv, 'Rank,Team,NET\r\n1,San Antonio Spurs,10.2\r\n2,Boston Celtics,-3.5');
});
