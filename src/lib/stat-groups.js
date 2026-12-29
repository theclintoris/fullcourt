export const ALL_TIME = 'all-time';

function normalizeName(name) {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

export function groupTeamKey([code, name], allTime) {
  return allTime ? name.replace(/^LA Clippers$/, 'Los Angeles Clippers') : code;
}

function compareGroups(a, b) {
  return b.combined - a.combined
    || (b.season ?? 0) - (a.season ?? 0)
    || a.team.name.localeCompare(b.team.name)
    || a.players.map(({ name }) => name).join('|').localeCompare(b.players.map(({ name }) => name).join('|'));
}

function matchesPlayers(group, required, queryIndex = 0, used = 0) {
  if (queryIndex === required) return true;
  return group.some((player, index) => {
    const playerBit = 1 << index;
    return !(used & playerBit) && (player.matches & (1 << queryIndex))
      && matchesPlayers(group, required, queryIndex + 1, used | playerBit);
  });
}

export function rankGroups(teams, {
  size, category, minimumGames, mode, bestPerTeam, selectedTeams, playerNames,
  allTime = false, limit = Infinity, winRates,
  resolvePlayer = null,
  playerFilter = null,
  combinedFilter = null,
  isAverage = false,
}) {
  const queries = playerNames.map(normalizeName).filter(Boolean);
  const requiredMask = (1 << queries.length) - 1;
  const selected = new Set(selectedTeams);
  const best = new Map();
  const ranked = [];

  for (const entry of teams) {
    const [code, name, logoCode, rows, season] = entry;
    const teamKey = groupTeamKey(entry, allTime);
    if (selected.size && !selected.has(teamKey)) continue;
    const team = { code, name, logoCode };
    const winRate = winRates?.(season, code, name);
    if (winRates && winRate == null) continue;
    const players = [];
    for (const row of rows) {
      let mapped = null;
      if (resolvePlayer) {
        mapped = resolvePlayer(row, { team, entry, season, category, mode, winRate });
        if (!mapped) continue;
        if (mapped.games < minimumGames) continue;
      } else {
        if (row[2] < minimumGames || (!winRates && !Number.isFinite(row[category.column]))) continue;
        const [id, playerName, games] = row;
        const total = row[category.column];
        mapped = {
          id,
          name: playerName,
          games,
          value: winRates ? winRate : mode === 'totals' ? total : total / games,
        };
      }
      if (playerFilter && !playerFilter(mapped)) continue;
      const nameKey = queries.length ? normalizeName(mapped.name) : '';
      const matches = queries.reduce((mask, query, index) =>
        nameKey.includes(query) ? mask | (1 << index) : mask, 0);
      players.push({ ...mapped, matches });
    }
    players.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    if (players.length < size || players.reduce((mask, player) => mask | player.matches, 0) !== requiredMask) continue;

    const group = [];
    let teamBest = best.get(teamKey);
    function visit(start, combined) {
      const needed = size - group.length;
      if (players.length - start < needed) return;
      const cutoff = (bestPerTeam ? teamBest : ranked[limit - 1])?.combined ?? -Infinity;
      let highest = combined;
      for (let index = start; index < start + needed; index += 1) highest += players[index].value;
      const upperBound = isAverage ? highest / size : highest;
      if (upperBound < cutoff || (winRates && highest <= cutoff * size)) return;

      if (!needed) {
        if (!matchesPlayers(group, queries.length)) return;
        const score = winRates ? winRate : isAverage ? combined / size : combined;
        if (combinedFilter && !combinedFilter(score)) return;
        const result = { team, season, players: [...group], combined: score };
        if (bestPerTeam) {
          if (!teamBest || compareGroups(result, teamBest) < 0) teamBest = result;
        } else {
          const index = ranked.findIndex((entry) => compareGroups(result, entry) < 0);
          if (index !== -1) ranked.splice(index, 0, result);
          else if (ranked.length < limit) ranked.push(result);
          if (ranked.length > limit) ranked.pop();
        }
        return;
      }

      for (let index = start; index <= players.length - needed; index += 1) {
        group.push(players[index]);
        visit(index + 1, combined + players[index].value);
        group.pop();
      }
    }

    visit(0, 0);
    if (bestPerTeam && teamBest) best.set(teamKey, teamBest);
  }
  return bestPerTeam ? [...best.values()].sort(compareGroups).slice(0, limit) : ranked;
}
