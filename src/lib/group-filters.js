import { computeFantasyScore, computeGameScore } from './player-filters.js';

export const GROUP_MEASURE_OPTIONS = [
  { id: 'per-game', label: 'Per game' },
  { id: 'totals', label: 'Totals' },
  { id: 'per36', label: 'Per 36' },
  { id: 'per100', label: 'Per 100' },
];

export const GROUP_FILTER_GROUPS = ['Combined', 'Volume', 'Per game', 'Shooting', 'Advanced'];

export const GROUP_EXTRA_CATEGORIES = [
  { id: 'fpts', label: 'Fantasy score (FPTS)', isComputed: true },
  { id: 'gmSc', label: 'Game Score (GmSc)', isComputed: true, needsEnriched: true },
  { id: 'stocks', label: 'Stocks (STL+BLK)', isComputed: true },
  { id: 'playedWinPct', label: 'Avg team W% in games played', isWinRate: true, isAverage: true, needsPeriod: true },
  { id: 'regularWinPct', label: 'Regular season team win %', isWinRate: true },
  { id: 'playoffWinPct', label: 'Playoff team win %', isWinRate: true },
];

export function extractEspnAthleteId(rawId) {
  const value = String(rawId || '').trim();
  const match = value.match(/:a:(\d+)$|~a:(\d+)$/);
  if (match) return match[1] || match[2];
  return /^\d+$/.test(value) ? value : null;
}

function round(value, places = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function numOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseBound(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Tuple layout: [id, name, gp, pts, trb, ast, stl, blk, x3p, fg, ft, tov, orb, drb, pf]
 */
export function computeTupleFantasyTotal(row) {
  if (!Array.isArray(row) || row.length < 12) return null;
  const pts = numOrNull(row[3]);
  if (pts === null) return null;
  const trb = numOrNull(row[4]) || 0;
  const ast = numOrNull(row[5]) || 0;
  const stl = numOrNull(row[6]) || 0;
  const blk = numOrNull(row[7]) || 0;
  const x3p = numOrNull(row[8]) || 0;
  const tov = numOrNull(row[11]) || 0;
  return round(pts + trb * 1.2 + ast * 1.5 + stl * 3 + blk * 3 + x3p * 0.5 - tov, 1);
}

export const GROUP_FILTER_DEFS = [
  { id: 'minCombined', label: 'Min Combined', group: 'Combined', op: '>=', step: '1', placeholder: '—', scope: 'group' },
  { id: 'maxCombined', label: 'Max Combined', group: 'Combined', op: '<=', step: '1', placeholder: '—', scope: 'group' },

  { id: 'minGp', label: 'Min GP', group: 'Volume', op: '>=', step: '1', min: '0', placeholder: '5', get: (p) => p.games },
  { id: 'maxGp', label: 'Max GP', group: 'Volume', op: '<=', step: '1', min: '0', placeholder: '82', get: (p) => p.games },
  { id: 'minMpg', label: 'Min MPG', group: 'Volume', op: '>=', step: '0.5', min: '0', placeholder: '0', needsEnriched: true, get: (p) => p.mpg },

  { id: 'minPts', label: 'Min PPG', group: 'Per game', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.pts },
  { id: 'minReb', label: 'Min RPG', group: 'Per game', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.reb },
  { id: 'minAst', label: 'Min APG', group: 'Per game', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (p) => p.stats?.ast },
  { id: 'minStl', label: 'Min SPG', group: 'Per game', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => p.stats?.stl },
  { id: 'minBlk', label: 'Min BPG', group: 'Per game', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => p.stats?.blk },
  { id: 'minStocks', label: 'Min Stocks', group: 'Per game', op: '>=', step: '0.1', min: '0', placeholder: '0', get: (p) => (numOrNull(p.stats?.stl) !== null && numOrNull(p.stats?.blk) !== null ? p.stats.stl + p.stats.blk : null) },
  { id: 'maxTov', label: 'Max TOV', group: 'Per game', op: '<=', step: '0.1', min: '0', placeholder: '—', get: (p) => p.stats?.tov },

  { id: 'minFgPct', label: 'Min FG%', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', needsEnriched: true, get: (p) => p.stats?.fgPct },
  { id: 'minTpPct', label: 'Min 3P%', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', needsEnriched: true, get: (p) => p.stats?.tpPct },
  { id: 'minFtPct', label: 'Min FT%', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', needsEnriched: true, get: (p) => p.stats?.ftPct },
  { id: 'minTpa', label: 'Min 3PA', group: 'Shooting', op: '>=', step: '0.5', min: '0', placeholder: '0', needsEnriched: true, get: (p) => p.stats?.tpa },
  { id: 'minEfgPct', label: 'Min eFG%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', needsEnriched: true, get: (p) => p.stats?.efgPct },

  { id: 'minTsPct', label: 'Min TS%', group: 'Advanced', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', needsEnriched: true, get: (p) => p.advanced?.tsPct ?? p.stats?.tsPct },
  { id: 'minUsgPct', label: 'Min USG%', group: 'Advanced', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', needsSeasonAdvanced: true, get: (p) => p.advanced?.usgPct },
  { id: 'minFpts', label: 'Min FPTS', group: 'Advanced', op: '>=', step: '1', min: '0', placeholder: '0', get: (p) => p.fantasyScore },
  { id: 'minGmSc', label: 'Min GmSc', group: 'Advanced', op: '>=', step: '0.5', placeholder: '0', needsEnriched: true, get: (p) => p.gameScore },
  { id: 'minPer', label: 'Min PER', group: 'Advanced', op: '>=', step: '0.5', placeholder: '0', needsSeasonAdvanced: true, get: (p) => p.advanced?.per },
  { id: 'minBpm', label: 'Min BPM', group: 'Advanced', op: '>=', step: '0.5', placeholder: '—', needsSeasonAdvanced: true, get: (p) => p.advanced?.bpm },
  { id: 'minWs', label: 'Min WS', group: 'Advanced', op: '>=', step: '0.5', placeholder: '0', needsSeasonAdvanced: true, get: (p) => p.advanced?.ws },
];

export const EMPTY_GROUP_FILTERS = Object.fromEntries(GROUP_FILTER_DEFS.map((def) => [def.id, '']));

export function qualifiedGroupGames(teams = []) {
  let maxGames = 0;
  for (const entry of teams) {
    const rows = entry?.[3] || [];
    for (const row of rows) {
      const gp = Number(row?.[2]) || 0;
      if (gp > maxGames) maxGames = gp;
    }
  }
  return maxGames > 0 ? Math.max(1, Math.round(maxGames * 0.7)) : 20;
}

export function buildGroupFilterPresets(size = 2, teams = [], { hasEnriched = false, hasAdvanced = false } = {}) {
  const qualGp = qualifiedGroupGames(teams);
  const perPlayerScore = size === 2 ? 20 : size === 3 ? 16 : size === 4 ? 13 : 11;
  const presets = [
    { id: 'qualified', label: `Qualified (${qualGp}+ GP)`, values: { minGp: String(qualGp) } },
    { id: 'scorers', label: `${perPlayerScore}+ PPG each`, values: { minPts: String(perPlayerScore) } },
    { id: 'twoWay', label: 'Two-Way (1.5+ STK)', values: { minStocks: '1.5' } },
    { id: 'playmakers', label: '4+ APG each', values: { minAst: '4' } },
    { id: 'fantasy', label: '30+ FPTS each', values: { minFpts: '30' } },
  ];
  if (hasEnriched) {
    presets.push(
      { id: 'rotation', label: 'Rotation (15+ MPG)', values: { minMpg: '15' } },
      { id: 'efficient', label: '58+ TS% each', values: { minTsPct: '58' } },
      { id: 'sharpshooters', label: '3PT (37% / 3+ 3PA)', values: { minTpPct: '37', minTpa: '3' } },
      { id: 'gamescore', label: '15+ GmSc each', values: { minGmSc: '15' } },
    );
  }
  if (hasAdvanced) {
    presets.push({ id: 'plusBpm', label: 'Positive BPM', values: { minBpm: '0' } });
  }
  return presets;
}

export function matchesGroupPlayerFilters(player, filters = {}) {
  for (const def of GROUP_FILTER_DEFS) {
    if (def.scope === 'group' || !def.get) continue;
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

export function matchesGroupCombinedFilters(combined, filters = {}) {
  const minCombined = parseBound(filters.minCombined);
  if (minCombined !== null && (!Number.isFinite(combined) || combined < minCombined)) return false;
  const maxCombined = parseBound(filters.maxCombined);
  if (maxCombined !== null && (!Number.isFinite(combined) || combined > maxCombined)) return false;
  return true;
}

export function getActiveGroupFilterChips(filters = {}) {
  const chips = [];
  for (const def of GROUP_FILTER_DEFS) {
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

export function countActiveGroupFilters(filters = {}) {
  let count = 0;
  for (const def of GROUP_FILTER_DEFS) {
    if (parseBound(filters[def.id]) !== null) count += 1;
  }
  return count;
}

const STAT_ID_BY_COLUMN = {
  3: 'pts',
  4: 'reb',
  5: 'ast',
  6: 'stl',
  7: 'blk',
  8: 'tpm',
  9: 'fgm',
  10: 'ftm',
  11: 'tov',
  12: 'oreb',
  13: 'dreb',
  14: 'pf',
};

/**
 * Builds the normalized player metrics object for a duo/trio/quad/best-5 row.
 * When `periodStat` is supplied (sub-period filter active), its exact gamelog games/stats override season tuples.
 */
export function resolveGroupPlayer(row, {
  category,
  mode = 'per-game',
  enriched = null,
  periodStat = null,
  teamPace = 100,
  isSubPeriod = false,
  winRate = null,
}) {
  const [id, playerName, rawGames] = row;
  if (isSubPeriod) {
    if (!periodStat || !(periodStat.games > 0)) return null;
    const games = periodStat.games;
    const mpg = numOrNull(periodStat.mpg);
    const s = periodStat.stats || {};
    const fantasyScore = computeFantasyScore({ stats: s });
    const gameScore = computeGameScore({ stats: s });
    const profile = {
      id,
      name: playerName,
      games,
      mpg,
      stats: s,
      advanced: {
        tsPct: periodStat.advanced?.tsPct ?? s.tsPct ?? null,
        threePtAr: periodStat.advanced?.threePtAr ?? null,
        ftr: periodStat.advanced?.ftr ?? null,
      },
      fantasyScore,
      gameScore,
      playedWinPct: numOrNull(periodStat.playedWinPct),
    };

    const value = pickGroupValue(profile, { category, mode, teamPace, winRate, periodTotalOverride: null });
    if (!Number.isFinite(value)) return null;
    return { ...profile, value };
  }

  const games = Number(rawGames) || 0;
  if (games <= 0) return null;
  const perGameFromTuple = (col) => (Number.isFinite(row[col]) ? row[col] / games : null);
  const tupleFptsTotal = computeTupleFantasyTotal(row);
  const tupleFptsPg = tupleFptsTotal !== null ? round(tupleFptsTotal / games, 1) : null;
  const eStats = enriched?.stats || {};
  const stats = {
    pts: perGameFromTuple(3),
    reb: perGameFromTuple(4),
    ast: perGameFromTuple(5),
    stl: perGameFromTuple(6),
    blk: perGameFromTuple(7),
    tpm: perGameFromTuple(8),
    fgm: perGameFromTuple(9),
    ftm: perGameFromTuple(10),
    tov: perGameFromTuple(11),
    oreb: perGameFromTuple(12),
    dreb: perGameFromTuple(13),
    pf: perGameFromTuple(14),
    fga: numOrNull(eStats.fga),
    tpa: numOrNull(eStats.tpa),
    fta: numOrNull(eStats.fta),
    fgPct: numOrNull(eStats.fgPct),
    tpPct: numOrNull(eStats.tpPct),
    ftPct: numOrNull(eStats.ftPct),
    efgPct: numOrNull(eStats.efgPct),
    tsPct: numOrNull(eStats.tsPct) ?? numOrNull(enriched?.advanced?.tsPct),
  };
  const fantasyScore = tupleFptsPg ?? numOrNull(enriched?.fantasyScore);
  const gameScore = numOrNull(enriched?.gameScore) ?? (stats.fga !== null ? computeGameScore({ stats }) : null);
  const profile = {
    id,
    name: playerName,
    games,
    mpg: numOrNull(enriched?.mpg),
    stats,
    advanced: enriched?.advanced || {},
    fantasyScore,
    gameScore,
    playedWinPct: numOrNull(enriched?.playedWinPct),
  };

  const tupleTotal = category?.id === 'fpts'
    ? tupleFptsTotal
    : category?.id === 'stocks'
      ? (Number.isFinite(row[6]) && Number.isFinite(row[7]) ? row[6] + row[7] : null)
      : Number.isFinite(row[category?.column])
        ? row[category.column]
        : null;

  const value = pickGroupValue(profile, {
    category,
    mode,
    teamPace,
    winRate,
    periodTotalOverride: tupleTotal,
    per100Override: enriched?.per100,
  });
  if (!Number.isFinite(value)) return null;
  return { ...profile, value };
}

function pickGroupValue(profile, { category, mode, teamPace, winRate, periodTotalOverride, per100Override }) {
  if (category?.id === 'playedWinPct') return numOrNull(profile.playedWinPct);
  if (category?.isWinRate) return numOrNull(winRate);

  let perGame = null;
  if (category?.id === 'fpts') {
    perGame = numOrNull(profile.fantasyScore);
  } else if (category?.id === 'gmSc') {
    perGame = numOrNull(profile.gameScore);
  } else if (category?.id === 'stocks') {
    const stl = numOrNull(profile.stats?.stl);
    const blk = numOrNull(profile.stats?.blk);
    perGame = stl !== null && blk !== null ? stl + blk : null;
  } else {
    const key = STAT_ID_BY_COLUMN[category?.column];
    perGame = key ? numOrNull(profile.stats?.[key]) : null;
  }

  if (mode === 'totals') {
    if (Number.isFinite(periodTotalOverride)) return periodTotalOverride;
    return perGame !== null ? round(perGame * profile.games, 1) : null;
  }
  if (mode === 'per36') {
    if (!(profile.mpg > 0) || perGame === null) return null;
    return round(perGame * (36 / profile.mpg), 2);
  }
  if (mode === 'per100') {
    const statKey = category?.id === 'fpts'
      ? null
      : category?.id === 'gmSc'
        ? null
        : category?.id === 'stocks'
          ? null
          : STAT_ID_BY_COLUMN[category?.column];
    if (statKey && per100Override && numOrNull(per100Override[statKey]) !== null) {
      return per100Override[statKey];
    }
    if (!(profile.mpg > 0) || !(teamPace > 0) || perGame === null) return null;
    const possessions = teamPace * (profile.mpg / 48);
    return possessions > 0 ? round(perGame * (100 / possessions), 2) : null;
  }
  return perGame;
}

function escapeCsvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildGroupCsv(groups = [], { allTime = false, formatValue = (v) => v, isWinRate = false } = {}) {
  const maxSize = groups.reduce((max, g) => Math.max(max, g.players.length), 0);
  const header = [
    'Rank',
    'Team',
    ...(allTime ? ['Season'] : []),
    ...Array.from({ length: maxSize }, (_, idx) => `Player ${idx + 1}`),
    isWinRate ? 'Win%' : 'Combined',
  ].map(escapeCsvCell).join(',');

  const lines = groups.map((group, index) => {
    const playerCells = Array.from({ length: maxSize }, (_, idx) => {
      const p = group.players[idx];
      return p ? `${p.name} (${formatValue(p.value)}, ${p.games} GP)` : '';
    });
    const cells = [
      index + 1,
      group.team.name,
      ...(allTime ? [group.season] : []),
      ...playerCells,
      formatValue(group.combined),
    ];
    return cells.map(escapeCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}
