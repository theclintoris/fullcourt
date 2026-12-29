import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  TIME_PERIOD_OPTIONS,
  parseEspnGamelogRows,
  selectGamesForPeriod,
  aggregateGamelogPeriod,
  parseEspnTeamScheduleRows,
  aggregateTeamSchedulePeriod,
} = require('../electron/time-periods.cjs');

const RAW_GAMELOG = {
  names: [
    'minutes',
    'fieldGoalsMade-fieldGoalsAttempted',
    'fieldGoalPct',
    'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
    'threePointPct',
    'freeThrowsMade-freeThrowsAttempted',
    'freeThrowPct',
    'totalRebounds',
    'assists',
    'blocks',
    'steals',
    'fouls',
    'turnovers',
    'points',
  ],
  seasonTypes: [
    {
      displayName: '2026-27 Regular Season',
      categories: [
        {
          displayName: 'december',
          events: [
            { eventId: 'g1', stats: ['30', '10-20', '50', '4-8', '50', '6-6', '100', '8', '10', '1', '2', '2', '3', '30'] },
            { eventId: 'g2', stats: ['40', '8-16', '50', '2-6', '33.3', '2-4', '50', '6', '4', '0', '1', '3', '1', '20'] },
          ],
        },
        {
          displayName: 'november',
          events: [
            { eventId: 'g3', stats: ['20', '4-10', '40', '0-2', '0', '2-2', '100', '4', '2', '0', '0', '1', '2', '10'] },
          ],
        },
      ],
    },
    {
      displayName: '2026-27 Preseason',
      categories: [
        {
          displayName: 'preseason',
          events: [
            { eventId: 'pre1', stats: ['12', '5-5', '100', '1-1', '100', '0-0', '0', '1', '1', '0', '0', '0', '0', '11'] },
          ],
        },
      ],
    },
  ],
  events: {
    g1: { gameDate: '2026-12-28T03:00:00.000+00:00', atVs: 'vs', gameResult: 'W' },
    g2: { gameDate: '2026-12-22T03:00:00.000+00:00', atVs: '@', gameResult: 'L' },
    g3: { gameDate: '2026-11-15T03:00:00.000+00:00', atVs: 'vs', gameResult: 'W' },
    pre1: { gameDate: '2026-10-10T03:00:00.000+00:00', atVs: 'vs', gameResult: 'W' },
  },
};

test('parseEspnGamelogRows excludes preseason and sorts newest first', () => {
  const rows = parseEspnGamelogRows(RAW_GAMELOG);
  assert.deepEqual(rows.map((r) => r.id), ['g1', 'g2', 'g3']);
  assert.equal(rows[0].isHome, true);
  assert.equal(rows[1].isHome, false);
  assert.equal(rows[2].month, 11);
  assert.ok(TIME_PERIOD_OPTIONS.some((o) => o.id === 'last10'));
});

test('selectGamesForPeriod and aggregateGamelogPeriod handle last N, days, months, and splits', () => {
  const rows = parseEspnGamelogRows(RAW_GAMELOG);
  const nowMs = Date.parse('2026-12-29T00:00:00.000Z');

  assert.deepEqual(selectGamesForPeriod(rows, 'last5', nowMs).map((r) => r.id), ['g1', 'g2', 'g3']);
  assert.deepEqual(selectGamesForPeriod(rows, 'days7', nowMs).map((r) => r.id), ['g1', 'g2']);
  assert.deepEqual(selectGamesForPeriod(rows, 'month:12', nowMs).map((r) => r.id), ['g1', 'g2']);
  assert.deepEqual(selectGamesForPeriod(rows, 'month:11', nowMs).map((r) => r.id), ['g3']);
  assert.deepEqual(selectGamesForPeriod(rows, 'home', nowMs).map((r) => r.id), ['g1', 'g3']);
  assert.deepEqual(selectGamesForPeriod(rows, 'road', nowMs).map((r) => r.id), ['g2']);
  assert.deepEqual(selectGamesForPeriod(rows, 'wins', nowMs).map((r) => r.id), ['g1', 'g3']);
  assert.deepEqual(selectGamesForPeriod(rows, 'losses', nowMs).map((r) => r.id), ['g2']);

  const dec = aggregateGamelogPeriod(rows, 'month:12', nowMs);
  assert.equal(dec.games, 2);
  assert.equal(dec.mpg, 35);
  assert.equal(dec.stats.pts, 25);
  assert.equal(dec.stats.reb, 7);
  assert.equal(dec.stats.ast, 7);
  assert.equal(dec.stats.fgPct, 50);
  assert.equal(dec.stats.ftPct, 80);
  assert.equal(dec.playedWins, 1);
  assert.equal(dec.playedLosses, 1);
  assert.equal(dec.playedWinPct, 50);
  assert.equal(aggregateGamelogPeriod(rows, 'month:10', nowMs), null);
});

test('parseEspnTeamScheduleRows and aggregateTeamSchedulePeriod compute record, scoring, Pyth%, luck, and streak', () => {
  const raw = {
    events: [
      {
        id: 't1',
        date: '2026-12-28T01:00:00Z',
        competitions: [{
          status: { type: { completed: true } },
          competitors: [
            { team: { id: '24' }, homeAway: 'home', winner: true, score: { value: 120 } },
            { team: { id: '1' }, homeAway: 'away', winner: false, score: { value: 100 } },
          ],
        }],
      },
      {
        id: 't2',
        date: '2026-12-20T01:00:00Z',
        competitions: [{
          status: { type: { completed: true } },
          competitors: [
            { team: { id: '24' }, homeAway: 'away', winner: true, score: { value: 110 } },
            { team: { id: '2' }, homeAway: 'home', winner: false, score: { value: 105 } },
          ],
        }],
      },
      {
        id: 't3',
        date: '2026-11-18T01:00:00Z',
        competitions: [{
          status: { type: { completed: true } },
          competitors: [
            { team: { id: '24' }, homeAway: 'home', winner: false, score: { value: 98 } },
            { team: { id: '3' }, homeAway: 'away', winner: true, score: { value: 108 } },
          ],
        }],
      },
      {
        id: 'future',
        date: '2027-01-05T01:00:00Z',
        competitions: [{ status: { type: { completed: false } }, competitors: [] }],
      },
    ],
  };

  const rows = parseEspnTeamScheduleRows(raw, '24');
  assert.deepEqual(rows.map((r) => r.id), ['t1', 't2', 't3']);

  const dec = aggregateTeamSchedulePeriod(rows, 'month:12', Date.parse('2026-12-29T00:00:00Z'));
  assert.equal(dec.wins, 2);
  assert.equal(dec.losses, 0);
  assert.equal(dec.record, '2-0');
  assert.equal(dec.ppg, 115);
  assert.equal(dec.oppPpg, 102.5);
  assert.equal(dec.diff, 12.5);
  assert.equal(dec.streak, 'W2');
  assert.ok(dec.pythWinPct > 80);

  const home = aggregateTeamSchedulePeriod(rows, 'home', Date.parse('2026-12-29T00:00:00Z'));
  assert.equal(home.record, '1-1');
  assert.equal(home.streak, 'W1');
});
