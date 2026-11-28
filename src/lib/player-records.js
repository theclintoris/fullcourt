const NUMBERS = new Intl.NumberFormat('en-NZ');
const DATES = new Intl.DateTimeFormat('en-NZ', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export function playerRecordShard(playerId) {
  return [...playerId].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 16;
}

function normalizeName(value) {
  return value.toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ø/g, 'o')
    .replace(/['’\.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function indexPlayerNames(players) {
  return players.map(([id, name, first, last, aliases]) => ({
    id, name, first, last, names: [name, ...aliases].map(normalizeName),
  }));
}

export function findRecordPlayers(index, query, limit = 25, excludedIds = []) {
  const name = normalizeName(query);
  if (!name) return { players: [], total: 0 };
  const tokens = name.split(' ');
  const exact = [];
  const prefix = [];
  const matches = [];
  for (const player of index) {
    if (excludedIds.includes(player.id)) continue;
    if (player.names.includes(name)) {
      exact.push(player);
    } else if (player.names.some((alias) => alias.startsWith(name))) {
      prefix.push(player);
    } else if (player.names.some((alias) =>
      tokens.every((token) => alias.split(' ').some((part) => part.startsWith(token))),
    )) {
      matches.push(player);
    }
  }
  return {
    players: [...exact, ...prefix, ...matches].slice(0, limit),
    total: exact.length + prefix.length + matches.length,
  };
}

export function formatPlayerRecord(value, format = 'count') {
  if (value == null) return '—';
  if (format === 'percent') return `${value.toFixed(1)}%`;
  if (format === 'decimal') return value.toFixed(1);
  return NUMBERS.format(value);
}

export function recordDateLabel(date) {
  return DATES.format(new Date(`${date}T00:00:00Z`));
}

export function getPlayerHigh(profile, view, position) {
  const [contexts, values] = profile[view];
  const entry = values[position];
  if (!entry) return { value: null };
  const [value, contextIndex, made, attempts] = entry;
  const [when, team, opponentOrGames] = contexts[contextIndex];
  const detail = view === 'game' || view === 'playoffGame'
    ? [recordDateLabel(when), [team, opponentOrGames].filter(Boolean).join(' vs. ')]
    : [when, team, `${opponentOrGames} ${opponentOrGames === 1 ? 'game' : 'games'}`];
  if (attempts != null) detail.push(`${made}/${attempts} shooting`);
  return { value, detail: detail.filter(Boolean).join(' · ') };
}

export function careerComparisonValue(line, { position, format }, perGame) {
  const [games, values, partialPositions] = line;
  const partial = partialPositions.includes(position);
  if (!perGame || format !== 'count') return { value: values[position], format, partial };
  const value = games && values[position] != null && !partial ? values[position] / games : null;
  return { value, format: 'decimal' };
}
