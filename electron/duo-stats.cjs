'use strict';

const categories = require('./duo-categories.json');

const stateMarker = "window['__espnfitt__']=";

function parseTeamDuoStats(html, season, team) {
  const marker = html.indexOf(stateMarker);
  const start = marker + stateMarker.length;
  const end = html.indexOf('</script>', start);
  if (marker < 0 || end < 0) throw new Error('ESPN team stats page is unavailable.');

  const state = JSON.parse(html.slice(start, end).trim().replace(/;$/, ''));
  const stats = state.page?.content?.stats;
  const selected = stats?.metadata?.currents;
  if (Number(selected?.season) !== season || String(selected?.seasontype) !== '2'
      || String(stats?.team?.id) !== team.espnId || stats?.playerStats?.length < 2
      || !Array.isArray(stats?.playerStats)) {
    throw new Error('ESPN did not return the expected team and season.');
  }

  const athletes = new Map();
  for (const table of stats.playerStats) {
    for (const { athlete, statGroups } of table) {
      if (!athlete?.uid || !athlete.name) continue;
      const player = athletes.get(athlete.uid) || { name: athlete.name, stats: new Map() };
      for (const stat of statGroups.stats) {
        // ESPN uses blank cells for zero counting stats in this table.
        if (stat.value === '' || Number.isFinite(stat.value)) {
          player.stats.set(stat.name, Number(stat.value));
        }
      }
      athletes.set(athlete.uid, player);
    }
  }

  const players = [];
  for (const [id, { name, stats: values }] of athletes) {
    const games = values.get('gamesPlayed');
    if (!Number.isInteger(games) || games < 1) continue;
    players.push([id, name, games, ...categories.map(([, , key]) =>
      values.has(key) ? Math.round(values.get(key) * games) : null,
    )]);
  }
  if (!players.some((player) => player.slice(3).every(Number.isFinite))) {
    throw new Error('ESPN has no player stats for this team yet.');
  }
  return [stats.team.abbrev, stats.team.displayName, team.logoCode, players];
}

module.exports = { parseTeamDuoStats };
