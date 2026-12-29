'use strict';

const TIME_PERIOD_OPTIONS = [
  { id: 'season', label: 'Full season', group: 'Season' },
  { id: 'last5', label: 'Last 5 games', group: 'Recent', count: 5 },
  { id: 'last10', label: 'Last 10 games', group: 'Recent', count: 10 },
  { id: 'last15', label: 'Last 15 games', group: 'Recent', count: 15 },
  { id: 'last20', label: 'Last 20 games', group: 'Recent', count: 20 },
  { id: 'days7', label: 'Last 7 days', group: 'Window', days: 7 },
  { id: 'days14', label: 'Last 14 days', group: 'Window', days: 14 },
  { id: 'days30', label: 'Last 30 days', group: 'Window', days: 30 },
  { id: 'month:10', label: 'October', group: 'Month', month: 10 },
  { id: 'month:11', label: 'November', group: 'Month', month: 11 },
  { id: 'month:12', label: 'December', group: 'Month', month: 12 },
  { id: 'month:1', label: 'January', group: 'Month', month: 1 },
  { id: 'month:2', label: 'February', group: 'Month', month: 2 },
  { id: 'month:3', label: 'March', group: 'Month', month: 3 },
  { id: 'month:4', label: 'April', group: 'Month', month: 4 },
  { id: 'home', label: 'Home games', group: 'Split' },
  { id: 'road', label: 'Road games', group: 'Split' },
  { id: 'wins', label: 'In wins', group: 'Split' },
  { id: 'losses', label: 'In losses', group: 'Split' },
];

const nbaMonthFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'numeric',
});

function round(value, places = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function parseMadeAttempted(raw) {
  const parts = String(raw || '').split('-');
  if (parts.length !== 2) return [0, 0];
  const made = Number.parseFloat(parts[0]);
  const attempted = Number.parseFloat(parts[1]);
  return [
    Number.isFinite(made) ? made : 0,
    Number.isFinite(attempted) ? attempted : 0,
  ];
}

function parseNum(raw) {
  const parsed = Number.parseFloat(String(raw ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function nbaMonthFromIso(iso) {
  const date = new Date(iso || '');
  if (Number.isNaN(date.getTime())) return null;
  return Number.parseInt(nbaMonthFormatter.format(date), 10);
}

/**
 * Extracts normalized regular-season game rows (newest first) from an ESPN gamelog JSON payload.
 */
function parseEspnGamelogRows(raw) {
  if (!raw || !Array.isArray(raw.names) || !Array.isArray(raw.seasonTypes)) return [];
  const regType = raw.seasonTypes.find((st) => /regular season/i.test(String(st?.displayName || '')))
    || raw.seasonTypes.find((st) => String(st?.type || '') === '2');
  if (!regType) return [];

  const idx = Object.fromEntries(raw.names.map((name, i) => [name, i]));
  const eventsMeta = raw.events || {};
  const seen = new Set();
  const rows = [];

  for (const cat of regType.categories || []) {
    for (const ev of cat.events || []) {
      const eventId = String(ev?.eventId || '');
      if (!eventId || seen.has(eventId)) continue;
      seen.add(eventId);

      const stats = Array.isArray(ev?.stats) ? ev.stats : [];
      const meta = eventsMeta[eventId] || {};
      const gameDate = meta.gameDate || '';
      const ts = gameDate ? Date.parse(gameDate) : 0;
      const [fgm, fga] = parseMadeAttempted(stats[idx.fieldGoalsMade !== undefined ? idx.fieldGoalsMade : idx['fieldGoalsMade-fieldGoalsAttempted']]);
      const [tpm, tpa] = parseMadeAttempted(stats[idx['threePointFieldGoalsMade-threePointFieldGoalsAttempted']]);
      const [ftm, fta] = parseMadeAttempted(stats[idx['freeThrowsMade-freeThrowsAttempted']]);
      const min = parseNum(stats[idx.minutes]);

      rows.push({
        id: eventId,
        date: gameDate,
        ts: Number.isFinite(ts) ? ts : 0,
        month: nbaMonthFromIso(gameDate),
        isHome: String(meta.atVs || '').toLowerCase() === 'vs',
        result: String(meta.gameResult || '').toUpperCase(),
        min,
        fgm,
        fga,
        tpm,
        tpa,
        ftm,
        fta,
        reb: parseNum(stats[idx.totalRebounds]),
        ast: parseNum(stats[idx.assists]),
        blk: parseNum(stats[idx.blocks]),
        stl: parseNum(stats[idx.steals]),
        pf: parseNum(stats[idx.fouls]),
        tov: parseNum(stats[idx.turnovers]),
        pts: parseNum(stats[idx.points]),
      });
    }
  }

  rows.sort((a, b) => b.ts - a.ts);
  return rows;
}

function selectGamesForPeriod(rows = [], period = 'season', nowMs = Date.now()) {
  if (!Array.isArray(rows) || !rows.length) return [];
  if (!period || period === 'season') return rows;

  const opt = TIME_PERIOD_OPTIONS.find((item) => item.id === period);
  if (opt?.count) return rows.slice(0, opt.count);
  if (opt?.days) {
    const cutoff = nowMs - opt.days * 86_400_000;
    return rows.filter((row) => row.ts >= cutoff);
  }
  if (opt?.month) return rows.filter((row) => row.month === opt.month);
  if (period === 'home') return rows.filter((row) => row.isHome);
  if (period === 'road') return rows.filter((row) => !row.isHome);
  if (period === 'wins') return rows.filter((row) => row.result === 'W');
  if (period === 'losses') return rows.filter((row) => row.result === 'L');
  return rows;
}

function aggregateGamelogPeriod(rows = [], period = 'season', nowMs = Date.now()) {
  const picked = selectGamesForPeriod(rows, period, nowMs);
  if (!picked.length) return null;

  let gp = 0;
  let wins = 0;
  let losses = 0;
  let min = 0;
  let pts = 0;
  let reb = 0;
  let ast = 0;
  let stl = 0;
  let blk = 0;
  let tov = 0;
  let pf = 0;
  let fgm = 0;
  let fga = 0;
  let tpm = 0;
  let tpa = 0;
  let ftm = 0;
  let fta = 0;

  for (const row of picked) {
    gp += 1;
    if (row.result === 'W') wins += 1;
    else if (row.result === 'L') losses += 1;
    min += row.min || 0;
    pts += row.pts || 0;
    reb += row.reb || 0;
    ast += row.ast || 0;
    stl += row.stl || 0;
    blk += row.blk || 0;
    tov += row.tov || 0;
    pf += row.pf || 0;
    fgm += row.fgm || 0;
    fga += row.fga || 0;
    tpm += row.tpm || 0;
    tpa += row.tpa || 0;
    ftm += row.ftm || 0;
    fta += row.fta || 0;
  }

  const tsDenom = 2 * (fga + 0.44 * fta);
  const perG = (v) => round(v / gp, 1);
  const fgPct = fga > 0 ? round((fgm / fga) * 100, 1) : null;
  const tpPct = tpa > 0 ? round((tpm / tpa) * 100, 1) : null;
  const ftPct = fta > 0 ? round((ftm / fta) * 100, 1) : null;
  const efgPct = fga > 0 ? round(((fgm + 0.5 * tpm) / fga) * 100, 1) : null;
  const tsPct = tsDenom > 0 ? round((pts / tsDenom) * 100, 1) : null;
  const threePtAr = fga > 0 ? round((tpa / fga) * 100, 1) : null;
  const ftr = fga > 0 ? round((fta / fga) * 100, 1) : null;

  return {
    games: gp,
    mpg: perG(min),
    playedWins: wins + losses > 0 ? wins : null,
    playedLosses: wins + losses > 0 ? losses : null,
    playedWinPct: wins + losses > 0 ? round((wins / (wins + losses)) * 100, 1) : null,
    stats: {
      fgm: perG(fgm),
      fga: perG(fga),
      fgPct,
      tpm: perG(tpm),
      tpa: perG(tpa),
      tpPct,
      ftm: perG(ftm),
      fta: perG(fta),
      ftPct,
      oreb: null,
      dreb: null,
      reb: perG(reb),
      ast: perG(ast),
      stl: perG(stl),
      blk: perG(blk),
      tov: perG(tov),
      pf: perG(pf),
      pts: perG(pts),
      efgPct,
      tsPct,
    },
    advanced: {
      tsPct,
      threePtAr,
      ftr,
    },
  };
}

/**
 * Extracts normalized completed regular-season games (newest first) from an ESPN team schedule payload.
 */
function parseEspnTeamScheduleRows(raw, teamId) {
  if (!raw || !Array.isArray(raw.events)) return [];
  const targetId = String(teamId || '');
  const seen = new Set();
  const rows = [];

  for (const ev of raw.events) {
    const comp = ev?.competitions?.[0];
    if (!comp?.status?.type?.completed) continue;
    const eventId = String(ev?.id || '');
    if (!eventId || seen.has(eventId)) continue;
    seen.add(eventId);

    const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
    const own = competitors.find((c) => String(c?.team?.id || '') === targetId);
    const opp = competitors.find((c) => String(c?.team?.id || '') !== targetId);
    if (!own || !opp) continue;

    const pts = parseNum(own.score?.value ?? own.score?.displayValue);
    const oppPts = parseNum(opp.score?.value ?? opp.score?.displayValue);
    const gameDate = ev.date || '';
    const ts = gameDate ? Date.parse(gameDate) : 0;
    const result = own.winner === true || pts > oppPts ? 'W' : own.winner === false || oppPts > pts ? 'L' : '';

    rows.push({
      id: eventId,
      date: gameDate,
      ts: Number.isFinite(ts) ? ts : 0,
      month: nbaMonthFromIso(gameDate),
      isHome: String(own.homeAway || '').toLowerCase() === 'home',
      result,
      pts,
      oppPts,
    });
  }

  rows.sort((a, b) => b.ts - a.ts);
  return rows;
}

function computeStreakLabel(rows = []) {
  if (!rows.length || !rows[0].result) return '';
  const type = rows[0].result;
  let count = 0;
  for (const row of rows) {
    if (row.result === type) count += 1;
    else break;
  }
  return count > 0 ? `${type}${count}` : '';
}

function aggregateTeamSchedulePeriod(rows = [], period = 'season', nowMs = Date.now()) {
  const picked = selectGamesForPeriod(rows, period, nowMs);
  if (!picked.length) return null;

  let wins = 0;
  let losses = 0;
  let pts = 0;
  let oppPts = 0;

  for (const row of picked) {
    if (row.result === 'W') wins += 1;
    else if (row.result === 'L') losses += 1;
    pts += row.pts || 0;
    oppPts += row.oppPts || 0;
  }

  const gp = picked.length;
  const decided = wins + losses;
  const winPct = decided > 0 ? round(wins / decided, 3) : 0;
  const ppg = round(pts / gp, 1);
  const oppPpg = round(oppPts / gp, 1);
  const diff = ppg !== null && oppPpg !== null ? round(ppg - oppPpg, 1) : null;
  const pythDenom = pts > 0 && oppPts > 0 ? (pts ** 13.91) + (oppPts ** 13.91) : 0;
  const pythWinPct = pythDenom > 0
    ? round(((pts ** 13.91) / pythDenom) * 100, 1)
    : (pts > 0 && oppPts === 0 ? 100 : null);
  const luck = pythWinPct !== null && decided > 0 ? round((wins / decided) * 100 - pythWinPct, 1) : null;

  return {
    gamesPlayed: gp,
    wins,
    losses,
    record: `${wins}-${losses}`,
    winPct,
    ppg,
    oppPpg,
    diff,
    pythWinPct,
    luck,
    expWins: pythWinPct !== null ? round((pythWinPct / 100) * decided, 1) : null,
    expLosses: pythWinPct !== null ? round(((100 - pythWinPct) / 100) * decided, 1) : null,
    streak: computeStreakLabel(picked),
  };
}

module.exports = {
  TIME_PERIOD_OPTIONS,
  parseEspnGamelogRows,
  selectGamesForPeriod,
  aggregateGamelogPeriod,
  parseEspnTeamScheduleRows,
  aggregateTeamSchedulePeriod,
};
