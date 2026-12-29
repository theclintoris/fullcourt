import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStatDescription } from '../src/lib/stat-descriptions.js';

test('resolveStatDescription covers team, player, group, era, box score, standings, and cup metrics', () => {
  const keys = [
    // Team stats & Four Factors & Splits
    'displayName', 'wins', 'losses', 'winPct', 'confName', 'divisionName',
    'homeWinPct', 'roadWinPct', 'conferenceRecord', 'divisionRecord',
    'lastTenWinPct', 'streak', 'ppg', 'oppPpg', 'diff', 'ortg', 'drtg',
    'netRtg', 'pace', 'pythWinPct', 'luck', 'tsPct', 'efgPct', 'threePtAr',
    'ftr', 'tovPct', 'orbPct', 'drbPct', 'oppEfgPct', 'oppTovPct', 'oppFtr',
    'oppTsPct', 'oppThreePtAr', 'oppFgPct', 'oppTpPct', 'oppTov', 'dreb',
    'rebDiff', 'tovDiff', 'stl', 'stlPct', 'blk', 'blkPct', 'stocks',
    'twoPm', 'twoPa', 'twoPtPct', 'astPct', 'astToRatio', 'ptsPerShot',
    // Player stats & advanced
    'gp', 'regularWinPct', 'playedWinPct', 'mpg', 'min', 'oreb', 'pf',
    'fgPct', 'tpPct', 'ftPct', 'usgPct', 'fantasyScore', 'fptsPerMin',
    'gameScore', 'per', 'ows', 'dws', 'ws', 'ws48', 'bpm', 'vorp',
    // Box score, Standings, Era Lab, Group stats
    'PIE', '+/-', 'GB', 'STRK', 'L10', 'TS+', '3PAr+', 'FTr+',
    'Adj PTS/100', 'Scoring index', 'Combined', 'Average', 'trb', 'x3p',
    'playoffWinPct',
  ];

  for (const key of keys) {
    const info = resolveStatDescription(key);
    assert.ok(info?.name && info?.desc, `Missing stat description for "${key}"`);
  }
});

test('resolveStatDescription handles scaled /36, /100, Min/Max filters, and Cup PF context', () => {
  const pts36 = resolveStatDescription('PTS/36');
  assert.match(pts36.name, /Per 36/);
  assert.match(pts36.desc, /Per 36 minutes/);

  const ast100 = resolveStatDescription('AST/100');
  assert.match(ast100.name, /Per 100/);

  assert.equal(resolveStatDescription('Min ORtg')?.name, 'Offensive Rating');
  assert.equal(resolveStatDescription('Max DRtg')?.name, 'Defensive Rating');
  assert.equal(resolveStatDescription('Max TOV%')?.name, 'Turnover %');
  assert.equal(resolveStatDescription('PF')?.name, 'Personal Fouls');
  assert.equal(resolveStatDescription('PF', { context: 'cup' })?.name, 'Points For');
  assert.equal(resolveStatDescription('PA', { context: 'cup' })?.name, 'Points Against');
  assert.equal(resolveStatDescription('San Antonio Spurs'), null);
});
