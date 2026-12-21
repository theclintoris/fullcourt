import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { metrics, rankings, years } = require('../src/data/statistical-outliers/index.json');
const allTime = require('../src/data/statistical-outliers/all-time.json');

test('the regular season and playoffs have separate all-time game highs and averages', () => {
  const points = metrics.findIndex(([id]) => id === 'pts');
  const high = rankings.indexOf('high');
  const [regular, playoffs] = allTime.map((phase) => phase[points][high][0]);
  assert.deepEqual([regular[0], regular[4], regular[7]], ['Wilt Chamberlain', 100, 1962]);
  assert.deepEqual([playoffs[0], playoffs[4], playoffs[7]], ['Michael Jordan', 63, 1986]);
  assert.ok(Math.abs(regular[5] - 50.36) < 0.01);
  assert.ok(Math.abs(playoffs[6] - 33.45) < 0.01);
});

test('each board is ordered for its ranking and all-time leaders also appear in their season boards', () => {
  for (const [phase, phaseBoards] of allTime.entries()) {
    for (const [metric, metricBoards] of phaseBoards.entries()) {
      for (const [ranking, board] of metricBoards.entries()) {
        assert.equal(board.length, 10);
        const scores = board.map((row) => {
          if (!ranking) return row[4];
          assert.notEqual(row[4 + ranking], null);
          return row[4] - row[4 + ranking];
        });
        assert.ok(scores.every((value, index) => !index || scores[index - 1] + 0.000002 >= value));
        for (const row of board) {
          assert.ok(years.includes(row[7]));
          const season = require(`../src/data/statistical-outliers/${row[7]}.json`);
          assert.ok(season[phase][metric][ranking].some((entry) => JSON.stringify(entry) === JSON.stringify(row)));
        }
      }
    }
  }
});
