import { computeFantasyScore, computeGameScore } from './player-filters.js';

export const PLAYER_STAT_MODES = [
  { id: 'perGame', label: 'Per game' },
  { id: 'totals', label: 'Totals' },
  { id: 'per36', label: 'Per 36' },
  { id: 'per100', label: 'Per 100' },
  { id: 'advanced', label: 'Advanced' },
];

export const PLAYER_TIME_PERIODS = [
  { group: 'Season', options: [{ id: 'season', label: 'Full season' }] },
  {
    group: 'Recent games',
    options: [
      { id: 'last5', label: 'Last 5 games' },
      { id: 'last10', label: 'Last 10 games' },
      { id: 'last15', label: 'Last 15 games' },
      { id: 'last20', label: 'Last 20 games' },
    ],
  },
  {
    group: 'Date window',
    options: [
      { id: 'days7', label: 'Last 7 days' },
      { id: 'days14', label: 'Last 14 days' },
      { id: 'days30', label: 'Last 30 days' },
    ],
  },
  {
    group: 'By month',
    options: [
      { id: 'month:10', label: 'October' },
      { id: 'month:11', label: 'November' },
      { id: 'month:12', label: 'December' },
      { id: 'month:1', label: 'January' },
      { id: 'month:2', label: 'February' },
      { id: 'month:3', label: 'March' },
      { id: 'month:4', label: 'April' },
    ],
  },
  {
    group: 'Splits',
    options: [
      { id: 'home', label: 'Home games' },
      { id: 'road', label: 'Road games' },
      { id: 'wins', label: 'In wins' },
      { id: 'losses', label: 'In losses' },
    ],
  },
];

export function timePeriodLabel(periodId) {
  for (const section of PLAYER_TIME_PERIODS) {
    const match = section.options.find((opt) => opt.id === periodId);
    if (match) return match.label;
  }
  return 'Full season';
}

function round(value, places = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function numOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function scaleValue(value, factor, places = 1) {
  const n = numOrNull(value);
  if (n === null || !Number.isFinite(factor) || factor <= 0) return null;
  return round(n * factor, places);
}

export function getPlayerExtras(player) {
  const s = player?.stats || {};
  const a = player?.advanced || {};
  const fgm = numOrNull(s.fgm);
  const fga = numOrNull(s.fga);
  const tpm = numOrNull(s.tpm);
  const tpa = numOrNull(s.tpa);
  const fta = numOrNull(s.fta);
  const pts = numOrNull(s.pts);
  const ast = numOrNull(s.ast);
  const tov = numOrNull(s.tov);
  const stl = numOrNull(s.stl);
  const blk = numOrNull(s.blk);
  const mpg = numOrNull(player?.mpg);
  const fpts = numOrNull(player?.fantasyScore) ?? computeFantasyScore(player);

  return {
    efgPct: numOrNull(s.efgPct) ?? (fga > 0 && fgm !== null ? round(((fgm + 0.5 * (tpm || 0)) / fga) * 100, 1) : null),
    tsPct: numOrNull(a.tsPct) ?? numOrNull(s.tsPct),
    threePtAr: numOrNull(a.threePtAr) ?? (fga > 0 && tpa !== null ? round((tpa / fga) * 100, 1) : null),
    ftr: numOrNull(a.ftr) ?? (fga > 0 && fta !== null ? round((fta / fga) * 100, 1) : null),
    astToRatio: ast !== null && tov !== null && tov > 0 ? round(ast / tov, 2) : null,
    stocks: stl !== null && blk !== null ? round(stl + blk, 1) : null,
    ptsPerShot: pts !== null && fga !== null && fga > 0 ? round(pts / fga, 2) : null,
    fptsPerMin: fpts !== null && mpg !== null && mpg > 0 ? round(fpts / mpg, 2) : null,
  };
}

export function getScaledPlayerLine(player, mode, era = null) {
  const s = player?.stats || {};
  const games = numOrNull(player?.games) || 0;
  const mpg = numOrNull(player?.mpg) || 0;

  if (mode === 'totals') {
    const line = {
      min: games > 0 && mpg > 0 ? round(mpg * games, 0) : null,
      pts: scaleValue(s.pts, games, 0),
      reb: scaleValue(s.reb, games, 0),
      oreb: scaleValue(s.oreb, games, 0),
      dreb: scaleValue(s.dreb, games, 0),
      ast: scaleValue(s.ast, games, 0),
      stl: scaleValue(s.stl, games, 0),
      blk: scaleValue(s.blk, games, 0),
      tov: scaleValue(s.tov, games, 0),
      pf: scaleValue(s.pf, games, 0),
      fgm: scaleValue(s.fgm, games, 0),
      fga: scaleValue(s.fga, games, 0),
      tpm: scaleValue(s.tpm, games, 0),
      tpa: scaleValue(s.tpa, games, 0),
      ftm: scaleValue(s.ftm, games, 0),
      fta: scaleValue(s.fta, games, 0),
      fpts: scaleValue(player?.fantasyScore ?? computeFantasyScore(player), games, 0),
      gmSc: numOrNull(player?.gameScore) ?? computeGameScore(player),
    };
    return line;
  }

  if (mode === 'per36') {
    const factor = mpg > 0 ? 36 / mpg : 0;
    const line = {
      pts: scaleValue(s.pts, factor, 1),
      reb: scaleValue(s.reb, factor, 1),
      oreb: scaleValue(s.oreb, factor, 1),
      dreb: scaleValue(s.dreb, factor, 1),
      ast: scaleValue(s.ast, factor, 1),
      stl: scaleValue(s.stl, factor, 1),
      blk: scaleValue(s.blk, factor, 1),
      tov: scaleValue(s.tov, factor, 1),
      pf: scaleValue(s.pf, factor, 1),
      fgm: scaleValue(s.fgm, factor, 1),
      fga: scaleValue(s.fga, factor, 1),
      tpm: scaleValue(s.tpm, factor, 1),
      tpa: scaleValue(s.tpa, factor, 1),
      ftm: scaleValue(s.ftm, factor, 1),
      fta: scaleValue(s.fta, factor, 1),
    };
    return {
      ...line,
      fpts: computeFantasyScore({ stats: line }),
      gmSc: computeGameScore({ stats: line }),
    };
  }

  if (mode === 'per100') {
    const p100 = player?.per100 || null;
    const estFactor = !p100 && mpg > 0 && era?.pace > 0
      ? 100 / (era.pace * (mpg / 48))
      : 0;
    const fallbackFactor = p100 && numOrNull(s.pts) > 0 && numOrNull(p100.pts) !== null
      ? p100.pts / s.pts
      : estFactor;
    const pick = (key) => {
      if (p100 && numOrNull(p100[key]) !== null) return round(p100[key], 1);
      return scaleValue(s[key], fallbackFactor, 1);
    };
    const line = {
      pts: pick('pts'),
      reb: pick('reb'),
      oreb: pick('oreb'),
      dreb: pick('dreb'),
      ast: pick('ast'),
      stl: pick('stl'),
      blk: pick('blk'),
      tov: pick('tov'),
      pf: pick('pf'),
      fgm: pick('fgm'),
      fga: pick('fga'),
      tpm: pick('tpm'),
      tpa: pick('tpa'),
      ftm: pick('ftm'),
      fta: pick('fta'),
    };
    return {
      ...line,
      fpts: computeFantasyScore({ stats: line }),
      gmSc: computeGameScore({ stats: line }),
    };
  }

  return {
    pts: numOrNull(s.pts),
    reb: numOrNull(s.reb),
    oreb: numOrNull(s.oreb),
    dreb: numOrNull(s.dreb),
    ast: numOrNull(s.ast),
    stl: numOrNull(s.stl),
    blk: numOrNull(s.blk),
    tov: numOrNull(s.tov),
    pf: numOrNull(s.pf),
    fgm: numOrNull(s.fgm),
    fga: numOrNull(s.fga),
    tpm: numOrNull(s.tpm),
    tpa: numOrNull(s.tpa),
    ftm: numOrNull(s.ftm),
    fta: numOrNull(s.fta),
    fpts: numOrNull(player?.fantasyScore) ?? computeFantasyScore(player),
    gmSc: numOrNull(player?.gameScore) ?? computeGameScore(player),
  };
}

export function summarizeCohort(players = []) {
  if (!players.length) return null;
  const avg = (getter) => {
    let sum = 0;
    let count = 0;
    for (const player of players) {
      const value = numOrNull(getter(player));
      if (value === null) continue;
      sum += value;
      count += 1;
    }
    return count > 0 ? sum / count : null;
  };
  return {
    count: players.length,
    ppg: round(avg((p) => p.stats?.pts), 1),
    tsPct: round(avg((p) => p.extras?.tsPct ?? p.advanced?.tsPct), 1),
    astTo: round(avg((p) => p.extras?.astToRatio), 2),
    fpts: round(avg((p) => p.fantasyScore), 1),
    per: round(avg((p) => p.advanced?.per), 1),
  };
}

function escapeCsvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildPlayerCsv(players = [], columns = []) {
  const header = ['Rank', ...columns.map((col) => col.label)].map(escapeCsvCell).join(',');
  const lines = players.map((player, index) => {
    const cells = [
      index + 1,
      ...columns.map((col) => {
        if (col.id === 'name') return player.name;
        const val = col.accessor ? col.accessor(player) : '';
        return val === null || val === undefined ? '' : val;
      }),
    ];
    return cells.map(escapeCsvCell).join(',');
  });
  return [header, ...lines].join('\r\n');
}
