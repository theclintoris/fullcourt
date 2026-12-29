export const MIN_GP_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 65, 70];

function roundOne(value) {
  return Math.round(value * 10) / 10;
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function computeFantasyScore(player) {
  const s = player?.stats;
  if (!s || finiteOrNull(s.pts) === null) return null;
  const value =
    (s.pts || 0) * 1 +
    (s.reb || 0) * 1.2 +
    (s.ast || 0) * 1.5 +
    (s.stl || 0) * 3 +
    (s.blk || 0) * 3 +
    (s.tpm || 0) * 0.5 -
    (s.tov || 0) * 1;
  return Number.isFinite(value) ? roundOne(value) : null;
}

export function computeGameScore(player) {
  const s = player?.stats;
  if (!s || finiteOrNull(s.pts) === null) return null;
  const oreb = finiteOrNull(s.oreb);
  const dreb = finiteOrNull(s.dreb);
  const reboundTerm = oreb !== null && dreb !== null
    ? 0.7 * oreb + 0.3 * dreb
    : 0.4 * (s.reb || 0);
  const value =
    (s.pts || 0) +
    0.4 * (s.fgm || 0) -
    0.7 * (s.fga || 0) -
    0.4 * ((s.fta || 0) - (s.ftm || 0)) +
    reboundTerm +
    (s.stl || 0) +
    0.7 * (s.ast || 0) +
    0.7 * (s.blk || 0) -
    0.4 * (s.pf || 0) -
    (s.tov || 0);
  return Number.isFinite(value) ? roundOne(value) : null;
}

export function withDerivedPlayerStats(player) {
  const fantasyScore = player?.fantasyScore ?? computeFantasyScore(player);
  const gameScore = player?.gameScore ?? computeGameScore(player);
  return { ...player, fantasyScore, gameScore };
}

export const PLAYER_FILTER_DEFS = [
  { id: 'minGp', label: 'Min GP', group: 'Volume', op: '>=', step: '1', min: '0', placeholder: '0', get: (p) => p.games },
  { id: 'maxGp', label: 'Max GP', group: 'Volume', op: '<=', step: '1', min: '0', placeholder: '82', get: (p) => p.games },
  { id: 'minMpg', label: 'Min MPG', group: 'Volume', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.mpg },

  { id: 'minPts', label: 'Min PPG', group: 'Per game', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.pts },
  { id: 'minReb', label: 'Min RPG', group: 'Per game', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.reb },
  { id: 'minAst', label: 'Min APG', group: 'Per game', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.ast },
  { id: 'minStl', label: 'Min SPG', group: 'Per game', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => p.stats?.stl },
  { id: 'minBlk', label: 'Min BPG', group: 'Per game', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => p.stats?.blk },
  { id: 'maxTov', label: 'Max TOV', group: 'Per game', op: '<=', step: '0.1', min: '0', placeholder: '—', get: (p) => p.stats?.tov },

  { id: 'minFgPct', label: 'Min FG%', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', get: (p) => p.stats?.fgPct },
  { id: 'minTpPct', label: 'Min 3P%', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', get: (p) => p.stats?.tpPct },
  { id: 'minFtPct', label: 'Min FT%', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', get: (p) => p.stats?.ftPct },
  { id: 'minTpa', label: 'Min 3PA', group: 'Shooting', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.tpa },
  { id: 'minEfgPct', label: 'Min eFG%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', get: (p) => p.extras?.efgPct ?? p.stats?.efgPct },
  { id: 'minStocks', label: 'Min Stocks', group: 'Per game', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => (p.stats?.stl != null && p.stats?.blk != null ? p.stats.stl + p.stats.blk : null) },
  { id: 'minAstTo', label: 'Min AST/TO', group: 'Advanced', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => (p.extras?.astToRatio ?? (p.stats?.tov > 0 && p.stats?.ast != null ? p.stats.ast / p.stats.tov : null)) },

  { id: 'minTsPct', label: 'Min TS%', group: 'Advanced', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', get: (p) => p.advanced?.tsPct ?? p.stats?.tsPct },
  { id: 'minUsgPct', label: 'Min USG%', group: 'Advanced', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', get: (p) => p.advanced?.usgPct },
  { id: 'minFpts', label: 'Min FPTS', group: 'Advanced', op: '>=', step: '1', min: '0', placeholder: '0', get: (p) => p.fantasyScore ?? computeFantasyScore(p) },
  { id: 'minGmSc', label: 'Min GmSc', group: 'Advanced', op: '>=', step: '0.5', placeholder: '0', get: (p) => p.gameScore ?? computeGameScore(p) },
  { id: 'minPer', label: 'Min PER', group: 'Advanced', op: '>=', step: '0.5', placeholder: '0', bbrOnly: true, get: (p) => p.advanced?.per },
  { id: 'minBpm', label: 'Min BPM', group: 'Advanced', op: '>=', step: '0.5', placeholder: '—', bbrOnly: true, get: (p) => p.advanced?.bpm },
  { id: 'minWs', label: 'Min WS', group: 'Advanced', op: '>=', step: '0.5', placeholder: '0', bbrOnly: true, get: (p) => p.advanced?.ws },
];

export const EMPTY_PLAYER_FILTERS = Object.fromEntries(PLAYER_FILTER_DEFS.map((def) => [def.id, '']));

export const FILTER_GROUPS = ['Volume', 'Per game', 'Shooting', 'Advanced'];

export function qualifiedMinGames(players = []) {
  let maxGames = 0;
  for (const player of players) {
    const gp = Number(player?.games) || 0;
    if (gp > maxGames) maxGames = gp;
  }
  return maxGames > 0 ? Math.max(1, Math.round(maxGames * 0.7)) : 20;
}

export function buildFilterPresets(players = []) {
  const qualGp = qualifiedMinGames(players);
  return [
    { id: 'qualified', label: `Qualified (${qualGp}+ GP)`, values: { minGp: String(qualGp) } },
    { id: 'rotation', label: 'Rotation (15+ MPG)', values: { minMpg: '15' } },
    { id: 'scorers', label: '20+ PPG', values: { minPts: '20' } },
    { id: 'playmakers', label: '6+ APG', values: { minAst: '6' } },
    { id: 'rebounders', label: '8+ RPG', values: { minReb: '8' } },
    { id: 'efficient', label: '60+ TS%', values: { minTsPct: '60' } },
    { id: 'fantasy', label: '40+ FPTS', values: { minFpts: '40' } },
    { id: 'gamescore', label: '20+ GmSc', values: { minGmSc: '20' } },
    { id: 'threeAndD', label: '3&D (38% / 1.8 STK)', values: { minTpPct: '38', minTpa: '3', minStocks: '1.8' } },
    { id: 'club504090', label: '50 / 40 / 90', values: { minFgPct: '50', minTpPct: '40', minFtPct: '90' } },
  ];
}

function parseBound(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function matchesStatFilters(player, filters = {}) {
  for (const def of PLAYER_FILTER_DEFS) {
    const bound = parseBound(filters[def.id]);
    if (bound === null) continue;
    const rawValue = def.get(player);
    const value = typeof rawValue === 'number' ? rawValue : Number.parseFloat(rawValue);
    if (!Number.isFinite(value)) return false;
    if (def.op === '>=' && value < bound) return false;
    if (def.op === '<=' && value > bound) return false;
  }
  return true;
}

export function filterPlayers(players = [], { search = '', teamFilter = 'ALL', positionFilter = 'ALL', filters = {} } = {}) {
  const query = String(search || '').trim().toLowerCase();
  return players.filter((player) => {
    if (query) {
      const haystack = `${player.name} ${player.teamLabel} ${player.position}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (teamFilter !== 'ALL' && player.team !== teamFilter) return false;
    if (positionFilter !== 'ALL' && player.position !== positionFilter) return false;
    return matchesStatFilters(player, filters);
  });
}

export function getActiveFilterChips(filters = {}) {
  const chips = [];
  for (const def of PLAYER_FILTER_DEFS) {
    const bound = parseBound(filters[def.id]);
    if (bound === null) continue;
    const shortLabel = def.label.replace(/^(?:Min|Max)\s+/, '');
    const symbol = def.op === '<=' ? '≤' : '≥';
    chips.push({
      id: def.id,
      text: `${shortLabel} ${symbol} ${bound}${def.suffix || ''}`,
    });
  }
  return chips;
}

export function countActiveStatFilters(filters = {}) {
  let count = 0;
  for (const def of PLAYER_FILTER_DEFS) {
    if (parseBound(filters[def.id]) !== null) count += 1;
  }
  return count;
}
