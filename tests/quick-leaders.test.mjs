import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALL_LEADER_CATEGORIES,
  DEFAULT_LEADER_KEYS,
  buildQuickGameLeaders,
} from '../src/lib/quick-leaders.js';
import { findMatchingNbaGame } from '../src/lib/video-match.js';

const MOCK_GAME = {
  id: '999',
  status: { state: 'in', shortDetail: 'Q3 4:12' },
  away: { id: '2', abbreviation: 'BOS', score: 78, logo: '' },
  home: { id: '5', abbreviation: 'CLE', score: 74, logo: '' },
  players: [
    {
      teamId: '2',
      athletes: [
        {
          id: 'p1',
          name: 'Jayson Tatum',
          starter: true,
          didNotPlay: false,
          stats: { min: 26, pts: 24, reb: 7, ast: 5, stl: 2, blk: 1, tov: 3, pf: 2, fgm: 8, fga: 16, tpm: 3, tpa: 7, ftm: 5, fta: 6, oreb: 1, dreb: 6, plusMinus: 6 },
        },
        {
          id: 'p2',
          name: 'Jaylen Brown',
          starter: true,
          didNotPlay: false,
          stats: { min: 25, pts: 24, reb: 5, ast: 3, stl: 1, blk: 0, tov: 1, pf: 1, fgm: 9, fga: 14, tpm: 2, tpa: 4, ftm: 4, fta: 4, oreb: 0, dreb: 5, plusMinus: 4 },
        },
        {
          id: 'p3',
          name: 'Bench Zero',
          starter: false,
          didNotPlay: true,
          stats: { min: 0, pts: 99, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, plusMinus: 0 },
        },
      ],
    },
    {
      teamId: '5',
      athletes: [
        {
          id: 'c1',
          name: 'Donovan Mitchell',
          starter: true,
          didNotPlay: false,
          stats: { min: 27, pts: 28, reb: 4, ast: 6, stl: 1, blk: 0, tov: 2, pf: 2, fgm: 10, fga: 20, tpm: 4, tpa: 9, ftm: 4, fta: 4, oreb: 1, dreb: 3, plusMinus: -2 },
        },
      ],
    },
  ],
};

test('buildQuickGameLeaders defaults to the 5 major stats, TOV, and GmSc and handles ties & DNPs', () => {
  assert.deepEqual(DEFAULT_LEADER_KEYS, ['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'gmSc']);
  const result = buildQuickGameLeaders(MOCK_GAME);
  assert.equal(result.hasAnyStat, true);
  assert.deepEqual(result.rows.map((r) => r.label), ['PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'GmSc']);

  const ptsRow = result.rows.find((r) => r.key === 'pts');
  assert.equal(ptsRow.away.display, '24');
  assert.equal(ptsRow.away.extraTies, 1);
  assert.equal(ptsRow.home.display, '28');

  const blkRow = result.rows.find((r) => r.key === 'blk');
  assert.equal(blkRow.away.display, '1');
  assert.equal(blkRow.home, null);

  const tovRow = result.rows.find((r) => r.key === 'tov');
  assert.equal(tovRow.away.display, '3');
  assert.equal(tovRow.home.display, '2');

  const gmScRow = result.rows.find((r) => r.key === 'gmSc');
  assert.ok(gmScRow.away.value > 15);
  assert.ok(gmScRow.home.value > 15);
});

test('buildQuickGameLeaders supports custom extra categories and box score players list', () => {
  const keys = ALL_LEADER_CATEGORIES.map((c) => c.key);
  const result = buildQuickGameLeaders(MOCK_GAME, keys);
  assert.ok(result.rows.some((r) => r.key === 'fpts'));
  assert.ok(result.rows.some((r) => r.key === 'tsPct'));
  assert.ok(result.rows.some((r) => r.key === 'pie'));
  assert.equal(result.away.players.length, 2); // DNP excluded
  assert.equal(result.home.players.length, 1);
});

test('findMatchingNbaGame matches by ESPN team ids or normalized abbreviations', () => {
  const board = [{ id: '999', away: { id: '2', abbreviation: 'BOS' }, home: { id: '5', abbreviation: 'CLE' } }];
  assert.equal(findMatchingNbaGame(board, { teams: [{ espnId: '5', abbreviation: 'CLE' }, { espnId: '2', abbreviation: 'BOS' }] })?.id, '999');
  assert.equal(findMatchingNbaGame(board, { teams: [{ abbreviation: 'LAL' }, { abbreviation: 'SAS' }] }), null);
});
