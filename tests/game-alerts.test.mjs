import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import alerts from '../electron/game-alerts.cjs';

const favorites = { teams: ['13', '2'], tipOff: true, closeGame: true };
const game = (period, clock, awayScore = 103, homeScore = 108, state = 'in') => ({
  id: '123',
  status: { state, period, clock },
  away: { id: '13', displayName: 'Los Angeles Lakers', abbreviation: 'LAL', score: awayScore },
  home: { id: '2', displayName: 'Boston Celtics', abbreviation: 'BOS', score: homeScore },
});

test('tip-off requires a favorite team and a recent start', () => {
  assert.equal(alerts.getGameAlerts(game(1, '12:00'), favorites)[0].key, 'tip-123');
  assert.deepEqual(alerts.getGameAlerts(game(1, '12:00', null, null, 'pre'), favorites), []);
  assert.deepEqual(alerts.getGameAlerts(game(1, '09:59'), favorites), []);
  assert.deepEqual(alerts.getGameAlerts(game(1, '12:00'), { ...favorites, teams: ['9'] }), []);
});

test('close alerts include a tied game and the five-point and five-minute boundaries', () => {
  assert.equal(alerts.getGameAlerts(game(4, '5:00'), favorites)[0].key, 'close-123');
  assert.equal(alerts.getGameAlerts(game(5, '0.8', 112, 112), favorites)[0].key, 'close-123');
  for (const candidate of [
    game(3, '2:00'), game(4, '5:01'), game(4, '5:00', 102, 108),
    game(4, '0.0'), game(4, ''), game(4, '1:00', null, 2), game(4, '1:00', 1, 2, 'post'),
  ]) assert.deepEqual(alerts.getGameAlerts(candidate, favorites), []);
  assert.deepEqual(alerts.getGameAlerts(game(4, '1:00'), { ...favorites, closeGame: false }), []);
});

test('NBA dates include the previous slate shortly after midnight Eastern', () => {
  assert.deepEqual(alerts.scoreboardDates(Date.parse('2026-12-01T06:00Z')), ['20261201', '20261130']);
  assert.deepEqual(alerts.scoreboardDates(Date.parse('2026-12-01T18:00Z')), ['20261201']);
  assert.deepEqual(alerts.normalizePreferences({ teams: ['2', '2', '13', 4, '99'], tipOff: false }),
    { teams: ['2', '13'], tipOff: false, closeGame: true });
});

test('following both teams delivers one alert and preserves deduplication across launches', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'fullcourt-alert-test-'));
  const notify = t.mock.fn();
  const competitor = (id, homeAway) => ({ team: { id }, homeAway, score: '105' });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    events: [{
      id: '9000',
      status: { type: { state: 'in' }, period: 4, displayClock: '04:51' },
      competitions: [{ competitors: [competitor('13', 'away'), competitor('2', 'home')] }],
    }],
  })));

  let observed;
  const firstAlert = new Promise((resolve) => { observed = resolve; });
  const first = alerts.createGameAlerts(directory, (alert) => {
    notify(alert);
    observed();
  });
  let restored;
  try {
    first.save(favorites);
    await firstAlert;
    first.stop();
    restored = alerts.createGameAlerts(directory, notify);
    assert.deepEqual(restored.get(), favorites);
    await restored.start();
    assert.equal(notify.mock.callCount(), 1);
  } finally {
    first.stop();
    restored?.stop();
    rmSync(join(directory, 'game-alerts.json'), { force: true });
    rmdirSync(directory);
  }
});
