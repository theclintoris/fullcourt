import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PLAYER_STAT_MODES,
  buildPlayerCsv,
  getPlayerExtras,
  getScaledPlayerLine,
  summarizeCohort,
} from '../src/lib/player-views.js';

const PLAYER = {
  id: '1',
  name: 'Test, Star',
  team: 'SAS',
  games: 20,
  mpg: 24,
  fantasyScore: 43.6,
  gameScore: 21.0,
  stats: {
    pts: 20, reb: 8, oreb: 2, dreb: 6, ast: 4, stl: 2, blk: 1, tov: 2, pf: 3,
    fgm: 7, fga: 14, tpm: 2, tpa: 5, ftm: 4, fta: 5,
  },
  advanced: { tsPct: 61.7, threePtAr: 35.7, ftr: 35.7, per: 24.0 },
  per100: {
    pts: 40, reb: 16, oreb: 4, dreb: 12, ast: 8, stl: 4, blk: 2, tov: 4, pf: 6,
    fgm: 14, fga: 28, tpm: 4, tpa: 10, ftm: 8, fta: 10,
  },
};

test('getScaledPlayerLine calculates Totals, Per 36, and Per 100 accurately', () => {
  assert.ok(PLAYER_STAT_MODES.some((m) => m.id === 'per36'));
  assert.ok(PLAYER_STAT_MODES.some((m) => m.id === 'per100'));

  const totals = getScaledPlayerLine(PLAYER, 'totals');
  assert.equal(totals.min, 480);
  assert.equal(totals.pts, 400);
  assert.equal(totals.reb, 160);
  assert.equal(totals.fpts, 872);

  const per36 = getScaledPlayerLine(PLAYER, 'per36');
  assert.equal(per36.pts, 30);
  assert.equal(per36.reb, 12);
  assert.equal(per36.ast, 6);
  assert.equal(per36.stl, 3);
  assert.equal(per36.fpts, 65.4);

  const per100 = getScaledPlayerLine(PLAYER, 'per100');
  assert.equal(per100.pts, 40);
  assert.equal(per100.oreb, 4);
  assert.equal(per100.dreb, 12);
  assert.equal(per100.fpts, 87.2);
});

test('getPlayerExtras and summarizeCohort compute efficiency ratios and cohort averages', () => {
  const extras = getPlayerExtras(PLAYER);
  assert.equal(extras.efgPct, 57.1);
  assert.equal(extras.astToRatio, 2);
  assert.equal(extras.stocks, 3);
  assert.equal(extras.ptsPerShot, 1.43);
  assert.equal(extras.fptsPerMin, 1.82);

  const summary = summarizeCohort([{ ...PLAYER, extras }]);
  assert.equal(summary.count, 1);
  assert.equal(summary.ppg, 20);
  assert.equal(summary.tsPct, 61.7);
  assert.equal(summary.astTo, 2);
});

test('buildPlayerCsv escapes commas and includes rank and column values', () => {
  const csv = buildPlayerCsv(
    [PLAYER],
    [
      { id: 'name', label: 'Player', accessor: (p) => p.name },
      { id: 'pts', label: 'PPG', accessor: (p) => p.stats.pts },
    ],
  );
  assert.equal(csv, 'Rank,Player,PPG\r\n1,"Test, Star",20');
});
