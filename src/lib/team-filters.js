export const TEAM_STAT_MODES = [
  { id: 'overview', label: 'Overview' },
  { id: 'fourFactors', label: 'Four Factors' },
  { id: 'offense', label: 'Offense' },
  { id: 'defense', label: 'Defense' },
  { id: 'shooting', label: 'Shooting' },
  { id: 'splits', label: 'Splits' },
];

export const TEAM_CONFERENCES = ['East', 'West'];

export const TEAM_DIVISIONS = [
  'Atlantic',
  'Central',
  'Southeast',
  'Northwest',
  'Pacific',
  'Southwest',
];

export const TEAM_FILTER_GROUPS = ['Record & Ratings', 'Offense', 'Defense', 'Shooting'];

function numOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function round(value, places = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export const TEAM_FILTER_DEFS = [
  { id: 'minWins', label: 'Min W', group: 'Record & Ratings', op: '>=', step: '1', min: '0', placeholder: '0', get: (t) => t.wins },
  { id: 'maxLosses', label: 'Max L', group: 'Record & Ratings', op: '<=', step: '1', min: '0', placeholder: '82', get: (t) => t.losses },
  { id: 'minWinPct', label: 'Min Win%', group: 'Record & Ratings', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', get: (t) => (numOrNull(t.winPct) !== null ? t.winPct * 100 : null) },
  { id: 'minDiff', label: 'Min DIFF', group: 'Record & Ratings', op: '>=', step: '0.5', placeholder: '—', get: (t) => t.diff },
  { id: 'minPyth', label: 'Min Pyth%', group: 'Record & Ratings', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', get: (t) => t.pythWinPct },
  { id: 'maxLuck', label: 'Max Luck', group: 'Record & Ratings', op: '<=', step: '0.5', placeholder: '—', suffix: '%', get: (t) => t.luck },
  { id: 'minOrtg', label: 'Min ORtg', group: 'Record & Ratings', op: '>=', step: '0.5', placeholder: '0', fullSeasonOnly: true, get: (t) => t.ortg },
  { id: 'maxDrtg', label: 'Max DRtg', group: 'Record & Ratings', op: '<=', step: '0.5', placeholder: '—', fullSeasonOnly: true, get: (t) => t.drtg },
  { id: 'minNet', label: 'Min NET', group: 'Record & Ratings', op: '>=', step: '0.5', placeholder: '—', fullSeasonOnly: true, get: (t) => t.netRtg },
  { id: 'minPace', label: 'Min Pace', group: 'Record & Ratings', op: '>=', step: '0.5', placeholder: '0', fullSeasonOnly: true, get: (t) => t.pace },
  { id: 'maxPace', label: 'Max Pace', group: 'Record & Ratings', op: '<=', step: '0.5', placeholder: '—', fullSeasonOnly: true, get: (t) => t.pace },

  { id: 'minPpg', label: 'Min PPG', group: 'Offense', op: '>=', step: '0.5', min: '0', placeholder: '0', get: (t) => t.ppg },
  { id: 'minAst', label: 'Min AST', group: 'Offense', op: '>=', step: '0.5', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.stats?.ast },
  { id: 'minAstPct', label: 'Min AST%', group: 'Offense', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.astPct },
  { id: 'minAstTo', label: 'Min AST/TO', group: 'Offense', op: '>=', step: '0.1', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.astToRatio },
  { id: 'maxTov', label: 'Max TOV', group: 'Offense', op: '<=', step: '0.5', min: '0', placeholder: '—', fullSeasonOnly: true, get: (t) => t.stats?.tov },
  { id: 'maxTovPct', label: 'Max TOV%', group: 'Offense', op: '<=', step: '0.5', min: '0', max: '100', placeholder: '—', suffix: '%', fullSeasonOnly: true, get: (t) => t.tovPct },
  { id: 'minOrbPct', label: 'Min ORB%', group: 'Offense', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.orbPct },
  { id: 'minPtsPerShot', label: 'Min PTS/FGA', group: 'Offense', op: '>=', step: '0.02', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.ptsPerShot },

  { id: 'maxOppPpg', label: 'Max OPP', group: 'Defense', op: '<=', step: '0.5', min: '0', placeholder: '—', get: (t) => t.oppPpg },
  { id: 'maxOppEfg', label: 'Max Opp eFG%', group: 'Defense', op: '<=', step: '0.5', min: '0', max: '100', placeholder: '—', suffix: '%', fullSeasonOnly: true, get: (t) => t.oppEfgPct },
  { id: 'minOppTovPct', label: 'Min Opp TOV%', group: 'Defense', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.oppTovPct },
  { id: 'minDrbPct', label: 'Min DRB%', group: 'Defense', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.drbPct },
  { id: 'maxOppFtr', label: 'Max Opp FTr', group: 'Defense', op: '<=', step: '0.5', min: '0', max: '100', placeholder: '—', suffix: '%', fullSeasonOnly: true, get: (t) => t.oppFtr },
  { id: 'minStl', label: 'Min STL', group: 'Defense', op: '>=', step: '0.2', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.stats?.stl },
  { id: 'minBlk', label: 'Min BLK', group: 'Defense', op: '>=', step: '0.2', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.stats?.blk },
  { id: 'minStocks', label: 'Min STK', group: 'Defense', op: '>=', step: '0.5', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.stocks },

  { id: 'minFgPct', label: 'Min FG%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.stats?.fgPct },
  { id: 'minTpPct', label: 'Min 3P%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.stats?.tpPct },
  { id: 'minFtPct', label: 'Min FT%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.stats?.ftPct },
  { id: 'minTpa', label: 'Min 3PA', group: 'Shooting', op: '>=', step: '1', min: '0', placeholder: '0', fullSeasonOnly: true, get: (t) => t.stats?.tpa },
  { id: 'minEfgPct', label: 'Min eFG%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.efgPct },
  { id: 'minTsPct', label: 'Min TS%', group: 'Shooting', op: '>=', step: '0.5', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.tsPct },
  { id: 'minThreePtAr', label: 'Min 3PAr', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.threePtAr },
  { id: 'minFtr', label: 'Min FTr', group: 'Shooting', op: '>=', step: '1', min: '0', max: '100', placeholder: '0', suffix: '%', fullSeasonOnly: true, get: (t) => t.ftr },
];

export const EMPTY_TEAM_FILTERS = Object.fromEntries(TEAM_FILTER_DEFS.map((def) => [def.id, '']));

export function buildTeamFilterPresets({ isSubPeriod = false } = {}) {
  const presets = [
    { id: 'playoffPace', label: '55%+ Win%', values: { minWinPct: '55' } },
    { id: 'positiveDiff', label: '+4 DIFF', values: { minDiff: '4' } },
    { id: 'unlucky', label: 'Unlucky (≤ -3%)', values: { maxLuck: '-3' } },
    { id: 'highScoring', label: '116+ PPG', values: { minPpg: '116' } },
    { id: 'lowOpp', label: '≤ 110 OPP', values: { maxOppPpg: '110' } },
  ];
  if (!isSubPeriod) {
    presets.push(
      { id: 'contenders', label: 'Contenders (+5 NET)', values: { minNet: '5' } },
      { id: 'topOffense', label: '116+ ORtg', values: { minOrtg: '116' } },
      { id: 'eliteDefense', label: '≤ 111 DRtg', values: { maxDrtg: '111' } },
      { id: 'twoWay', label: 'Two-Way (114 / 111)', values: { minOrtg: '114', maxDrtg: '111' } },
      { id: 'fastPace', label: 'Fast Pace (101+)', values: { minPace: '101' } },
      { id: 'lowTov', label: 'Low TOV (≤ 13%)', values: { maxTovPct: '13' } },
      { id: 'bombers', label: '45%+ 3PAr', values: { minThreePtAr: '45' } },
      { id: 'glass', label: 'Glass (27+ ORB%)', values: { minOrbPct: '27' } },
      { id: 'rimPressure', label: 'FTr 28%+', values: { minFtr: '28' } },
    );
  }
  return presets;
}

function parseBound(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function matchesTeamFilters(team, filters = {}) {
  for (const def of TEAM_FILTER_DEFS) {
    const bound = parseBound(filters[def.id]);
    if (bound === null) continue;
    const rawValue = def.get(team);
    const value = typeof rawValue === 'number' ? rawValue : Number.parseFloat(rawValue);
    if (!Number.isFinite(value)) return false;
    if (def.op === '>=' && value < bound) return false;
    if (def.op === '<=' && value > bound) return false;
  }
  return true;
}

export function filterTeams(teams = [], {
  search = '',
  conference = 'ALL',
  division = 'ALL',
  filters = {},
} = {}) {
  const query = String(search || '').trim().toLowerCase();
  return teams.filter((team) => {
    if (query) {
      const hay = `${team.displayName || ''} ${team.abbreviation || ''} ${team.confName || ''} ${team.divisionName || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (conference !== 'ALL' && team.confName !== conference) return false;
    if (division !== 'ALL' && team.divisionName !== division) return false;
    return matchesTeamFilters(team, filters);
  });
}

export function getActiveTeamFilterChips(filters = {}) {
  const chips = [];
  for (const def of TEAM_FILTER_DEFS) {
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

export function countActiveTeamFilters(filters = {}) {
  let count = 0;
  for (const def of TEAM_FILTER_DEFS) {
    if (parseBound(filters[def.id]) !== null) count += 1;
  }
  return count;
}

export function summarizeTeamCohort(teams = []) {
  if (!teams.length) return null;
  const avg = (getter) => {
    let sum = 0;
    let count = 0;
    for (const team of teams) {
      const value = numOrNull(getter(team));
      if (value === null) continue;
      sum += value;
      count += 1;
    }
    return count > 0 ? sum / count : null;
  };
  return {
    count: teams.length,
    winPct: round(avg((t) => (numOrNull(t.winPct) !== null ? t.winPct * 100 : null)), 1),
    ppg: round(avg((t) => t.ppg), 1),
    oppPpg: round(avg((t) => t.oppPpg), 1),
    diff: round(avg((t) => t.diff), 1),
    ortg: round(avg((t) => t.ortg), 1),
    drtg: round(avg((t) => t.drtg), 1),
    netRtg: round(avg((t) => t.netRtg), 1),
    efgPct: round(avg((t) => t.efgPct), 1),
    tsPct: round(avg((t) => t.tsPct), 1),
  };
}

function escapeCsvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildTeamCsv(teams = [], columns = []) {
  const header = ['Rank', ...columns.map((col) => col.label)].map(escapeCsvCell).join(',');
  const lines = teams.map((team, index) => {
    const cells = [
      index + 1,
      ...columns.map((col) => {
        if (col.id === 'displayName') return team.displayName;
        const val = col.accessor ? col.accessor(team) : '';
        return val === null || val === undefined ? '' : val;
      }),
    ];
    return cells.map(escapeCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}
