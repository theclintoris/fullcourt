import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { rankGroups } from '../src/lib/stat-groups.js';

const require = createRequire(import.meta.url);
const { parseTeamDuoStats } = require('../electron/duo-stats.cjs');
const categories = require('../electron/duo-categories.json');
const teams2025 = require('../src/data/duo-seasons/2025.json');

function rank(teams = teams2025, options = {}) {
  return rankGroups(teams, {
    size: 2,
    category: { column: 3 },
    minimumGames: 5,
    mode: 'per-game',
    bestPerTeam: true,
    selectedTeams: [],
    playerNames: [],
    ...options,
  });
}

test('traded players only contribute the stats they recorded for the selected team', () => {
  const filters = { playerNames: ['irving', 'DONCIC'] };
  const [dallas] = rank(teams2025, filters);
  assert.equal(dallas.team.code, 'DAL');
  assert.equal(dallas.players.find(({ name }) => name.includes('Dončić')).games, 22);
  const [lakers] = rank(teams2025, { playerNames: ['LEBRON', 'DONCIC'], mode: 'totals' });
  assert.equal(lakers.team.code, 'LAL');
  assert.equal(lakers.players.find(({ name }) => name.includes('Dončić')).games, 28);
  assert.equal(lakers.combined, lakers.players.reduce((sum, player) => sum + player.value, 0));
  assert.deepEqual(rank(teams2025, { ...filters, selectedTeams: ['LAL'] }), []);
});

test('rankings honor games played, blank stats, team filters, and ranking mode', () => {
  const teams = [
    ['AAA', 'Team A', 'aaa', [['1', 'José One', 5, 25], ['2', 'Player Two', 5, 10], ['3', 'Player Three', 8, 16], ['4', 'Player Four', 2, 50]]],
    ['BBB', 'Team B', 'bbb', [['5', 'Player Five', 10, 60], ['6', 'Player Six', 10, 10], ['7', 'Player Seven', 10, null]]],
  ];
  assert.deepEqual(rank(teams).map(({ combined }) => combined), [7, 7]);
  assert.equal(rank(teams, { bestPerTeam: false }).length, 4);
  assert.equal(rank(teams, { minimumGames: 1 })[0].combined, 30);
  assert.equal(rank(teams, { mode: 'totals', selectedTeams: ['AAA'] })[0].combined, 41);
  assert.equal(rank(teams, { playerNames: ['two', 'jose'] })[0].combined, 7);
  assert.deepEqual(rank(teams, { playerNames: ['seven'] }), []);
});

test('all-time rankings keep team seasons separate and choose the best season per team', () => {
  const archive = [2024, 2025].flatMap((year) =>
    require(`../src/data/duo-seasons/${year}.json`).map((team) => [...team, year]));
  const filters = { allTime: true, selectedTeams: ['Dallas Mavericks'], playerNames: ['Doncic', 'Irving'] };
  const best = rank(archive, filters);
  const all = rank(archive, { ...filters, bestPerTeam: false });
  assert.equal(best.length, 1);
  assert.equal(best[0].season, 2024);
  assert.deepEqual(all.map(({ season }) => season), [2024, 2025]);
  assert.deepEqual(best[0], all[0]);
});

test('trios, quads, and groups of five match distinct players and respect the ranking limit', () => {
  const players = Array.from({ length: 8 }, (_, index) => [
    `id${index}`, index === 3 ? 'Player Star' : `Player ${index}`, 10, 100 - index * 10,
  ]);
  const teams = [['AAA', 'Team A', 'aaa', players, 2026]];
  for (const [size, combined] of [[3, 27], [4, 34], [5, 40]]) {
    const full = rank(teams, { size, bestPerTeam: false });
    assert.equal(full[0].combined, combined);
    assert.deepEqual(rank(teams, { size, bestPerTeam: false, limit: 10 }), full.slice(0, 10));
    const [group] = rank(teams, { size, playerNames: ['player', 'star'] });
    assert.equal(group.players.length, size);
    assert.ok(group.players.some(({ name }) => name === 'Player Star'));
    assert.deepEqual(rank(teams, { size, playerNames: ['star', 'star'] }), []);
  }
});

test('ESPN parsing merges shooting and box score tables by player ID', () => {
  const [box, shooting] = categories.reduce((groups, [key, , stat]) => {
    groups[['x3p', 'fg', 'ft'].includes(key) ? 1 : 0].push({ name: stat, value: key === 'blk' ? '' : 2.4 });
    return groups;
  }, [[{ name: 'gamesPlayed', value: 5 }], []]);
  const athlete = { uid: 'player-id', name: 'Example Player' };
  const stats = {
    team: { id: '13', abbrev: 'LAL', displayName: 'Los Angeles Lakers' },
    metadata: { currents: { season: '2027', seasontype: '2' } },
    playerStats: [box, shooting].map((entries) => [{ athlete, statGroups: { stats: entries } }]),
  };
  const state = { page: { content: { stats } } };
  const html = `<script>window['__espnfitt__']=${JSON.stringify(state)};</script>`;
  const team = { espnId: '13', logoCode: 'lal' };
  const [, , , [player]] = parseTeamDuoStats(html, 2027, team);
  assert.deepEqual(player, ['player-id', 'Example Player', 5, ...categories.map(([key]) => key === 'blk' ? 0 : 12)]);
  assert.throws(() => parseTeamDuoStats(html, 2026, team), /expected team and season/);
});
