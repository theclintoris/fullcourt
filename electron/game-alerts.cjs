'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getScoreboard } = require('./nba-service.cjs');

const DEFAULTS = { teams: [], tipOff: true, closeGame: true };
const DAY = 86_400_000;
const dateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
});

function normalizePreferences(value) {
  return {
    teams: [...new Set(Array.isArray(value?.teams) ? value.teams.filter((id) => typeof id === 'string' && /^(?:[1-9]|[12]\d|30)$/.test(id)) : [])],
    tipOff: value?.tipOff !== false,
    closeGame: value?.closeGame !== false,
  };
}

function scoreboardDates(now) {
  const parts = (date) => Object.fromEntries(dateFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  const key = ({ year, month, day }) => year + month + day;
  const today = parts(now);
  return Number(today.hour) < 5 ? [key(today), key(parts(now - DAY))] : [key(today)];
}

function getGameAlerts(game, preferences) {
  const { status, away, home, id } = game;
  if (!id || status?.state !== 'in' || !away || !home ||
      !preferences.teams.some((team) => team === away.id || team === home.id)) return [];
  const clock = /^(\d+):(\d{2}(?:\.\d+)?|\d\.\d+)$/.exec(status.clock);
  const seconds = clock ? Number(clock[1]) * 60 + Number(clock[2]) :
    /^\d+(?:\.\d+)?$/.test(status.clock) ? Number(status.clock) : NaN;
  const matchup = `${away.displayName} at ${home.displayName}`;
  if (preferences.tipOff && status.period === 1 && seconds > 600) {
    return [{ key: `tip-${id}`, title: 'Tip-off', body: `${matchup} is underway.` }];
  }
  if (preferences.closeGame && status.period >= 4 && seconds > 0 && seconds <= 300 &&
      Number.isFinite(away.score) && Number.isFinite(home.score) && Math.abs(away.score - home.score) <= 5) {
    const period = status.period === 4 ? 'Q4' : status.period === 5 ? 'OT' : `${status.period - 4}OT`;
    return [{ key: `close-${id}`, title: 'Close game', body: `${away.abbreviation} ${away.score} – ${home.score} ${home.abbreviation} · ${status.clock} ${period}` }];
  }
  return [];
}

function createGameAlerts(directory, notify) {
  const file = path.join(directory, 'game-alerts.json');
  let preferences = DEFAULTS;
  let sent = {};
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    preferences = normalizePreferences(saved.preferences);
    sent = Object.fromEntries(Object.entries(saved.sent || {}).filter(([, date]) => Date.now() - date < 3 * DAY));
  } catch { /* A fresh installation starts with no favorites. */ }

  let timer;
  let running = false;
  let revision = 0;
  const active = () => preferences.teams.length && (preferences.tipOff || preferences.closeGame);
  const persist = (nextPreferences, nextSent) => {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify({ preferences: nextPreferences, sent: nextSent }));
    fs.renameSync(file + '.tmp', file);
  };

  async function poll() {
    if (running || !active()) return;
    running = true;
    const startRevision = revision;
    let next = 60_000;
    try {
      const now = Date.now();
      const results = await Promise.allSettled(scoreboardDates(now).map((date) => getScoreboard(date)));
      if (startRevision !== revision) return;
      const games = results.flatMap((result) => result.status === 'fulfilled' && !result.value.stale ? result.value.data.games : []);
      const upcoming = games.some((game) => [game.away.id, game.home.id].some((id) => preferences.teams.includes(id)) &&
        (game.status.state === 'in' || (game.status.state === 'pre' && Date.parse(game.date) <= now + 10 * 60_000)));
      if (upcoming) next = 15_000;
      const nextSent = Object.fromEntries(Object.entries(sent).filter(([, date]) => now - date < 3 * DAY));
      const alerts = [];
      for (const game of games) {
        for (const alert of getGameAlerts(game, preferences)) {
          if (nextSent[alert.key]) continue;
          nextSent[alert.key] = now;
          alerts.push(alert);
        }
      }
      if (alerts.length) {
        persist(preferences, nextSent);
        sent = nextSent;
        alerts.forEach(notify);
      }
    } catch (error) {
      console.warn('[FullCourt] Game alerts could not update:', error.message);
    } finally {
      running = false;
      if (active()) timer = setTimeout(poll, startRevision === revision ? next : 0);
    }
  }

  return {
    start: poll,
    stop: () => { revision++; clearTimeout(timer); preferences = DEFAULTS; },
    get: () => preferences,
    save(value) {
      const next = normalizePreferences(value);
      persist(next, sent);
      preferences = next;
      revision++;
      clearTimeout(timer);
      void poll();
      return preferences;
    },
  };
}

module.exports = { createGameAlerts, getGameAlerts, normalizePreferences, scoreboardDates };
