'use strict';

const cheerio = require('cheerio');
const { ServiceError, getScoreboard, getGame } = require('./nba-service.cjs');
const { parseCupStandings } = require('./cup-standings.cjs');
const { parseTeamDuoStats } = require('./duo-stats.cjs');
const {
  parseEspnTeamReboundSplits,
  mergeReboundSplits,
  computeAdvancedLeagueStats,
} = require('./advanced-league.cjs');
const {
  parseEspnGamelogRows,
  aggregateGamelogPeriod,
  parseEspnTeamScheduleRows,
  aggregateTeamSchedulePeriod,
} = require('./time-periods.cjs');
const duoTeams = require('./duo-teams.json');

const NBA_TEAM_GROUPS = {
  BOS: { conf: 'East', div: 'Atlantic' },
  BKN: { conf: 'East', div: 'Atlantic' },
  BRK: { conf: 'East', div: 'Atlantic' },
  NJN: { conf: 'East', div: 'Atlantic' },
  NYK: { conf: 'East', div: 'Atlantic' },
  PHI: { conf: 'East', div: 'Atlantic' },
  TOR: { conf: 'East', div: 'Atlantic' },
  CHI: { conf: 'East', div: 'Central' },
  CLE: { conf: 'East', div: 'Central' },
  DET: { conf: 'East', div: 'Central' },
  IND: { conf: 'East', div: 'Central' },
  MIL: { conf: 'East', div: 'Central' },
  ATL: { conf: 'East', div: 'Southeast' },
  CHA: { conf: 'East', div: 'Southeast' },
  CHO: { conf: 'East', div: 'Southeast' },
  MIA: { conf: 'East', div: 'Southeast' },
  ORL: { conf: 'East', div: 'Southeast' },
  WAS: { conf: 'East', div: 'Southeast' },
  DEN: { conf: 'West', div: 'Northwest' },
  MIN: { conf: 'West', div: 'Northwest' },
  OKC: { conf: 'West', div: 'Northwest' },
  SEA: { conf: 'West', div: 'Northwest' },
  POR: { conf: 'West', div: 'Northwest' },
  UTA: { conf: 'West', div: 'Northwest' },
  GSW: { conf: 'West', div: 'Pacific' },
  LAC: { conf: 'West', div: 'Pacific' },
  LAL: { conf: 'West', div: 'Pacific' },
  PHX: { conf: 'West', div: 'Pacific' },
  PHO: { conf: 'West', div: 'Pacific' },
  SAC: { conf: 'West', div: 'Pacific' },
  DAL: { conf: 'West', div: 'Southwest' },
  HOU: { conf: 'West', div: 'Southwest' },
  MEM: { conf: 'West', div: 'Southwest' },
  NOP: { conf: 'West', div: 'Southwest' },
  NOH: { conf: 'West', div: 'Southwest' },
  SAS: { conf: 'West', div: 'Southwest' },
};

function parseRecordWinPct(record) {
  const match = String(record || '').trim().match(/^(\d+)\s*-\s*(\d+)$/);
  if (!match) return null;
  const w = Number.parseInt(match[1], 10);
  const l = Number.parseInt(match[2], 10);
  return w + l > 0 ? round((w / (w + l)) * 100, 1) : null;
}

function pythagoreanMetrics(ptsFor, ptsAgainst, wins, losses) {
  const decided = (wins || 0) + (losses || 0);
  if (!(ptsFor > 0 && ptsAgainst > 0)) {
    return { pythWinPct: null, luck: null, expWins: null, expLosses: null };
  }
  const pfExp = ptsFor ** 13.91;
  const paExp = ptsAgainst ** 13.91;
  const pythFrac = pfExp / (pfExp + paExp);
  const pythWinPct = round(pythFrac * 100, 1);
  const actualPct = decided > 0 ? (wins / decided) * 100 : null;
  const luck = actualPct !== null ? round(actualPct - pythWinPct, 1) : null;
  return {
    pythWinPct,
    luck,
    expWins: decided > 0 ? round(pythFrac * decided, 1) : null,
    expLosses: decided > 0 ? round((1 - pythFrac) * decided, 1) : null,
  };
}

const BBR_ORIGIN = 'https://www.basketball-reference.com';
const ESPN_STATS_ORIGIN = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics';
const ESPN_STANDINGS_URL = 'https://site.web.api.espn.com/apis/v2/sports/basketball/nba/standings';
const ESPN_TO_NBA_ABBR = {
  GS: 'GSW',
  NO: 'NOP',
  NY: 'NYK',
  SA: 'SAS',
  UTAH: 'UTA',
  WSH: 'WAS',
};
let fallbackLeague = null;
const LEAGUE_TIMEOUT_MS = 20000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36 FullCourt/1.1';
const MAX_CACHE_ENTRIES = 90;

const cache = new Map();
const inFlight = new Map();

function pruneCache() {
  if (cache.size <= MAX_CACHE_ENTRIES) return;
  const oldest = [...cache.entries()]
    .sort((a, b) => a[1].storedAt - b[1].storedAt)
    .slice(0, Math.max(0, cache.size - MAX_CACHE_ENTRIES));
  for (const [key] of oldest) cache.delete(key);
}

async function fetchText(url, attempt = 0, source = 'Basketball Reference') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LEAGUE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: source === 'Basketball Reference' ? {
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent': USER_AGENT,
      } : undefined,
    });

    if (!response.ok) {
      const status = response.status;
      if (status === 404) {
        throw new ServiceError(
          `That resource is not available from ${source}.`,
          'NOT_FOUND',
          404,
        );
      }
      if (status === 429) {
        throw new ServiceError(
          `${source} is rate limiting requests.`,
          'RATE_LIMITED',
          429,
        );
      }
      if (status >= 500 && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        return fetchText(url, attempt + 1, source);
      }
      throw new ServiceError(
        status === 403
          ? `${source} declined the data request. Try again in a minute.`
          : `${source} returned an error (${status}).`,
        status === 403 ? 'UPSTREAM_BLOCKED' : 'UPSTREAM_STATUS',
        status,
      );
    }

    return await response.text();
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    if ((error.name === 'AbortError' || error.name === 'TimeoutError') && attempt < 1) {
      return fetchText(url, attempt + 1, source);
    }
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      throw new ServiceError(`${source} took too long to respond.`, 'TIMEOUT');
    }
    if (attempt < 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fetchText(url, attempt + 1, source);
    }
    throw new ServiceError(
      `Could not reach ${source}. Check your internet connection and try again.`,
      'NETWORK_ERROR',
    );
  } finally {
    clearTimeout(timer);
  }
}

// Basketball Reference starts returning 429s when several season tables are
// requested at once. Keep every page request in one queue with a small gap;
// the cache means this cost is paid once per season.
let bbrQueue = Promise.resolve();
let lastBbrRequestAt = 0;
const BBR_REQUEST_GAP_MS = 550;

function queuedFetchText(url) {
  const task = bbrQueue.then(async () => {
    const wait = BBR_REQUEST_GAP_MS - (Date.now() - lastBbrRequestAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastBbrRequestAt = Date.now();
    return fetchText(url);
  });
  bbrQueue = task.catch(() => {});
  return task;
}

async function cachedFetch(key, ttl, staleFor, loader, source = 'Basketball Reference') {
  const now = Date.now();
  const entry = cache.get(key);

  if (entry && now - entry.storedAt < ttl) {
    return { data: entry.data, fetchedAt: entry.storedAt, stale: false };
  }
  if (inFlight.has(key)) return inFlight.get(key);

  const task = (async () => {
    try {
      const data = await loader();
      const storedAt = Date.now();
      cache.set(key, { data, storedAt });
      pruneCache();
      return { data, fetchedAt: storedAt, stale: false };
    } catch (error) {
      if (entry && now - entry.storedAt < staleFor) {
        return {
          data: entry.data,
          fetchedAt: entry.storedAt,
          stale: true,
          warning: `Showing the most recent ${source} data we could load.`,
        };
      }
      throw error;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, task);
  return task;
}

function round(value, places = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function nullableNumber(value) {
  if (value === null || value === undefined || value === '' || value === '--') return null;
  const parsed =
    typeof value === 'number' ? value : Number.parseFloat(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function asNumber(value, fallback = 0) {
  return nullableNumber(value) ?? fallback;
}

function percentage(value) {
  const parsed = nullableNumber(value);
  return parsed === null ? null : round(parsed * 100, 1);
}

function currentSeasonYear() {
  const now = new Date();
  const year = now.getUTCFullYear();
  return now.getUTCMonth() >= 8 ? year + 1 : year;
}

function normalizeSeasonYear(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return currentSeasonYear();
  return Math.min(currentSeasonYear(), Math.max(1950, parsed));
}

function seasonLabel(year) {
  return `${year - 1}-${String(year).slice(-2)}`;
}

function getFallbackSeason(year) {
  if (!fallbackLeague) {
    try {
      fallbackLeague = require('../src/data/league-fallback.json');
    } catch {
      fallbackLeague = { seasons: {} };
    }
  }
  return fallbackLeague.seasons?.[String(year)] || null;
}

function fallbackResult(year, error) {
  const season = getFallbackSeason(year);
  if (!season) return null;
  const warning =
    error?.status === 429
      ? 'Basketball Reference is rate limiting requests. Showing the cached league snapshot from Nov 1, 2026.'
      : 'Live Basketball Reference data is unavailable. Showing the cached league snapshot from Nov 1, 2026.';
  return {
    data: season,
    fetchedAt: fallbackLeague.generatedAt,
    stale: true,
    warning,
  };
}

function cleanName(value) {
  return String(value || '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function teamLogo(abbreviation) {
  if (!abbreviation || abbreviation === 'TOT') return '';
  return `https://a.espncdn.com/i/teamlogos/nba/500/${abbreviation.toLowerCase()}.png`;
}

function normalizeTeamAbbr(abbreviation) {
  const code = String(abbreviation || '').trim().toUpperCase();
  return ESPN_TO_NBA_ABBR[code] || code;
}

function espnCategoryMap(categoriesMeta = [], entries = []) {
  const namesByCat = new Map();
  for (const cat of categoriesMeta) {
    if (cat?.name && Array.isArray(cat.names) && cat.names.length > 0 && !namesByCat.has(cat.name)) {
      namesByCat.set(cat.name, cat.names);
    }
  }
  const own = {};
  const opponent = {};
  const seenCount = new Map();
  for (const entry of entries || []) {
    const catName = entry?.name;
    if (!catName) continue;
    const names = namesByCat.get(catName) || [];
    const values = {};
    const totals = Array.isArray(entry.totals) ? entry.totals : [];
    for (let i = 0; i < names.length; i += 1) {
      const key = names[i];
      if (!key) continue;
      const parsed = nullableNumber(totals[i]);
      if (!(key in values) || (values[key] === null && parsed !== null)) {
        values[key] = parsed;
      }
    }
    const display = String(entry.displayName || '').toLowerCase();
    const count = seenCount.get(catName) || 0;
    seenCount.set(catName, count + 1);
    const isOpponent = display.startsWith('opponent') || (!display && count > 0);
    if (isOpponent) opponent[catName] = { ...(opponent[catName] || {}), ...values };
    else own[catName] = { ...(own[catName] || {}), ...values };
  }
  return { own, opponent };
}

function parseEspnLeagueBundle(byTeamRaw, standingsInput, requestedYear) {
  const seasonYear = normalizeSeasonYear(requestedYear);
  const standings = standingsInput?.conferences
    ? standingsInput
    : standingsInput?.children
      ? parseStandings(standingsInput, seasonYear)
      : { conferences: [] };
  const standingsById = new Map();
  for (const conference of standings.conferences || []) {
    for (const team of conference.teams || []) {
      if (team?.id) standingsById.set(String(team.id), team);
    }
  }

  const teams = [];
  const teamTotalsById = new Map();
  const teamTotalsByAbbr = new Map();
  const leagueSums = {
    gp: 0,
    pts: 0,
    oppPts: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    oreb: 0,
    oppDreb: 0,
    tov: 0,
    poss: 0,
  };

  for (const item of byTeamRaw?.teams || []) {
    const meta = item?.team || {};
    const teamId = String(meta.id || '');
    const abbreviation = normalizeTeamAbbr(meta.abbreviation || '');
    if (!abbreviation) continue;
    const { own, opponent } = espnCategoryMap(byTeamRaw?.categories, item?.categories);
    const gen = own.general || {};
    const off = own.offensive || {};
    const def = own.defensive || {};
    const oppGen = opponent.general || {};
    const oppOff = opponent.offensive || {};
    const oppDef = opponent.defensive || {};
    const standing = standingsById.get(teamId) || null;
    const groupInfo = NBA_TEAM_GROUPS[abbreviation] || { conf: '', div: '' };

    const gp = asNumber(gen.gamesPlayed) || (standing ? standing.wins + standing.losses : 0);
    const wins = standing?.wins ?? 0;
    const losses = standing?.losses ?? 0;
    const games = (wins + losses) || gp;

    const pts = asNumber(off.points);
    const fgm = asNumber(off.fieldGoalsMade);
    const fga = asNumber(off.fieldGoalsAttempted);
    const tpm = asNumber(off.threePointFieldGoalsMade);
    const tpa = asNumber(off.threePointFieldGoalsAttempted);
    const ftm = asNumber(off.freeThrowsMade);
    const fta = asNumber(off.freeThrowsAttempted);
    const oreb = asNumber(off.offensiveRebounds);
    const dreb = asNumber(def.defensiveRebounds);
    const reb = asNumber(gen.rebounds);
    const ast = asNumber(off.assists);
    const stl = asNumber(def.steals);
    const blk = asNumber(def.blocks);
    const pf = asNumber(gen.fouls);
    const tov = asNumber(off.turnovers);

    const oppPts = asNumber(oppOff.points);
    const oppFgm = asNumber(oppOff.fieldGoalsMade);
    const oppFga = asNumber(oppOff.fieldGoalsAttempted);
    const oppTpm = asNumber(oppOff.threePointFieldGoalsMade);
    const oppTpa = asNumber(oppOff.threePointFieldGoalsAttempted);
    const oppFta = asNumber(oppOff.freeThrowsAttempted);
    const oppOreb = asNumber(oppOff.offensiveRebounds);
    const oppDreb = asNumber(oppDef.defensiveRebounds);
    const oppReb = asNumber(oppGen.rebounds);
    const oppAst = asNumber(oppOff.assists);
    const oppTov = asNumber(oppOff.turnovers);
    const oppPf = asNumber(oppGen.fouls);

    const tmPoss = fga + 0.44 * fta - oreb + tov;
    const oppPoss = oppFga > 0 ? oppFga + 0.44 * oppFta - oppOreb + oppTov : tmPoss;
    const poss = (tmPoss + oppPoss) / 2;

    const ppg = round(nullableNumber(off.avgPoints) ?? (gp > 0 ? pts / gp : null), 1);
    const oppPpg = round(nullableNumber(oppOff.avgPoints) ?? (gp > 0 ? oppPts / gp : null), 1);
    const diff = ppg !== null && oppPpg !== null ? round(ppg - oppPpg, 1) : null;
    const ortg = poss > 0 ? round((pts / poss) * 100, 1) : null;
    const drtg = poss > 0 ? round((oppPts / poss) * 100, 1) : null;
    const netRtg = ortg !== null && drtg !== null ? round(ortg - drtg, 1) : null;
    const pace = gp > 0 && poss > 0 ? round(poss / gp, 1) : null;
    const tsDenom = 2 * (fga + 0.44 * fta);
    const tsPct = tsDenom > 0 ? round((pts / tsDenom) * 100, 1) : null;
    const efgPct = fga > 0 ? round(((fgm + 0.5 * tpm) / fga) * 100, 1) : null;
    const threePtAr = fga > 0 ? round((tpa / fga) * 100, 1) : null;
    const ftr = fga > 0 ? round((fta / fga) * 100, 1) : null;
    const tovDenom = fga + 0.44 * fta + tov;
    const tovPct = tovDenom > 0 ? round((tov / tovDenom) * 100, 1) : null;
    const orbDenom = oreb + oppDreb;
    const orbPct = orbDenom > 0 ? round((oreb / orbDenom) * 100, 1) : null;
    const drbDenom = dreb + oppOreb;
    const drbPct = drbDenom > 0 ? round((dreb / drbDenom) * 100, 1) : null;

    const oppEfgPct = oppFga > 0 ? round(((oppFgm + 0.5 * oppTpm) / oppFga) * 100, 1) : null;
    const oppTsDenom = 2 * (oppFga + 0.44 * oppFta);
    const oppTsPct = oppTsDenom > 0 ? round((oppPts / oppTsDenom) * 100, 1) : null;
    const oppTovDenom = oppFga + 0.44 * oppFta + oppTov;
    const oppTovPct = oppTovDenom > 0 ? round((oppTov / oppTovDenom) * 100, 1) : null;
    const oppFtr = oppFga > 0 ? round((oppFta / oppFga) * 100, 1) : null;
    const oppThreePtAr = oppFga > 0 ? round((oppTpa / oppFga) * 100, 1) : null;

    const astPct = fgm > 0 ? round((ast / fgm) * 100, 1) : null;
    const astToRatio = tov > 0 ? round(ast / tov, 2) : null;
    const stlPct = oppPoss > 0 ? round((stl / oppPoss) * 100, 1) : null;
    const oppTwoPa = oppFga - oppTpa;
    const blkPct = oppTwoPa > 0 ? round((blk / oppTwoPa) * 100, 1) : null;
    const avgStl = round(nullableNumber(def.avgSteals), 1);
    const avgBlk = round(nullableNumber(def.avgBlocks), 1);
    const stocks = avgStl !== null && avgBlk !== null ? round(avgStl + avgBlk, 1) : null;
    const ptsPerShot = fga > 0 ? round(pts / fga, 2) : null;
    const tovDiff = gp > 0 ? round((oppTov - tov) / gp, 1) : null;
    const rebDiff = gp > 0 ? round((reb - oppReb) / gp, 1) : null;
    const pfDiff = gp > 0 ? round((oppPf - pf) / gp, 1) : null;
    const pyth = pythagoreanMetrics(pts, oppPts, wins, losses);

    const avgFgm = nullableNumber(off.avgFieldGoalsMade);
    const avgFga = nullableNumber(off.avgFieldGoalsAttempted);
    const avgTpm = nullableNumber(off.avgThreePointFieldGoalsMade);
    const avgTpa = nullableNumber(off.avgThreePointFieldGoalsAttempted);
    const twoPm = avgFgm !== null && avgTpm !== null ? round(avgFgm - avgTpm, 1) : null;
    const twoPa = avgFga !== null && avgTpa !== null ? round(avgFga - avgTpa, 1) : null;
    const twoPtPct = (fga - tpa) > 0 ? round(((fgm - tpm) / (fga - tpa)) * 100, 1) : null;

    if (gp > 0 && poss > 0) {
      leagueSums.gp += gp;
      leagueSums.pts += pts;
      leagueSums.oppPts += oppPts;
      leagueSums.fgm += fgm;
      leagueSums.fga += fga;
      leagueSums.tpm += tpm;
      leagueSums.tpa += tpa;
      leagueSums.ftm += ftm;
      leagueSums.fta += fta;
      leagueSums.oreb += oreb;
      leagueSums.oppDreb += oppDreb;
      leagueSums.tov += tov;
      leagueSums.poss += poss;
    }

    const logo = meta.logos?.[0]?.href || standing?.logo || teamLogo(abbreviation);
    const teamTotals = {
      id: teamId,
      abbreviation,
      gp,
      pace,
      pts,
      fgm,
      fga,
      tpm,
      ftm,
      fta,
      oreb,
      dreb: asNumber(def.defensiveRebounds),
      reb: asNumber(gen.rebounds),
      ast: asNumber(off.assists),
      stl: asNumber(def.steals),
      blk: asNumber(def.blocks),
      tov,
      pf: asNumber(gen.fouls),
      oppPts,
      oppFgm,
      oppFga,
      oppFtm: asNumber(oppOff.freeThrowsMade),
      oppFta,
      oppOreb,
      oppDreb,
      oppTov,
      usageDenom: fga + 0.44 * fta + tov,
    };
    if (teamId) teamTotalsById.set(teamId, teamTotals);
    teamTotalsByAbbr.set(abbreviation, teamTotals);

    teams.push({
      id: abbreviation,
      abbreviation,
      displayName: meta.displayName || meta.name || standing?.displayName || abbreviation,
      shortDisplayName: meta.shortDisplayName || meta.name || shortTeamName(meta.displayName || abbreviation),
      logo,
      color: '#5c6472',
      wins,
      losses,
      gamesPlayed: games,
      winPct: games > 0 ? round(wins / games, 3) : 0,
      record: `${wins}-${losses}`,
      ppg,
      oppPpg,
      diff,
      mov: diff,
      srs: null,
      ortg,
      drtg,
      netRtg,
      pace,
      ftr,
      threePtAr,
      tsPct,
      efgPct,
      tovPct,
      orbPct,
      drbPct,
      oppEfgPct,
      oppTsPct,
      oppTovPct,
      oppFtr,
      oppThreePtAr,
      astPct,
      astToRatio,
      stlPct,
      blkPct,
      stocks,
      ptsPerShot,
      tovDiff,
      rebDiff,
      pfDiff,
      ...pyth,
      confName: groupInfo.conf,
      divisionName: groupInfo.div,
      home: standing?.home || '',
      road: standing?.road || '',
      conferenceRecord: standing?.conference || '',
      divisionRecord: standing?.division || '',
      lastTen: standing?.lastTen || '',
      streak: standing?.streak || '',
      homeWinPct: parseRecordWinPct(standing?.home),
      roadWinPct: parseRecordWinPct(standing?.road),
      lastTenWinPct: parseRecordWinPct(standing?.lastTen),
      oppStats: {
        fgm: round(nullableNumber(oppOff.avgFieldGoalsMade), 1),
        fga: round(nullableNumber(oppOff.avgFieldGoalsAttempted), 1),
        fgPct: round(nullableNumber(oppOff.fieldGoalPct), 1),
        tpm: round(nullableNumber(oppOff.avgThreePointFieldGoalsMade), 1),
        tpa: round(nullableNumber(oppOff.avgThreePointFieldGoalsAttempted), 1),
        tpPct: round(nullableNumber(oppOff.threePointFieldGoalPct), 1),
        ftm: round(nullableNumber(oppOff.avgFreeThrowsMade), 1),
        fta: round(nullableNumber(oppOff.avgFreeThrowsAttempted), 1),
        ftPct: round(nullableNumber(oppOff.freeThrowPct), 1),
        oreb: round(nullableNumber(oppOff.avgOffensiveRebounds), 1),
        dreb: round(nullableNumber(oppDef.avgDefensiveRebounds), 1),
        reb: round(nullableNumber(oppGen.avgRebounds), 1),
        ast: round(nullableNumber(oppOff.avgAssists), 1),
        stl: round(nullableNumber(oppDef.avgSteals), 1),
        blk: round(nullableNumber(oppDef.avgBlocks), 1),
        tov: round(nullableNumber(oppOff.avgTurnovers), 1),
        pf: round(nullableNumber(oppGen.avgFouls), 1),
        ppg: oppPpg,
      },
      stats: {
        fgm: round(avgFgm, 1),
        fga: round(avgFga, 1),
        fgPct: round(nullableNumber(off.fieldGoalPct), 1),
        twoPm,
        twoPa,
        twoPtPct,
        tpm: round(avgTpm, 1),
        tpa: round(avgTpa, 1),
        tpPct: round(nullableNumber(off.threePointFieldGoalPct), 1),
        ftm: round(nullableNumber(off.avgFreeThrowsMade), 1),
        fta: round(nullableNumber(off.avgFreeThrowsAttempted), 1),
        ftPct: round(nullableNumber(off.freeThrowPct), 1),
        oreb: round(nullableNumber(off.avgOffensiveRebounds), 1),
        dreb: round(nullableNumber(def.avgDefensiveRebounds), 1),
        reb: round(nullableNumber(gen.avgRebounds), 1),
        ast: round(nullableNumber(off.avgAssists), 1),
        stl: avgStl,
        blk: avgBlk,
        tov: round(nullableNumber(off.avgTurnovers), 1),
        pf: round(nullableNumber(gen.avgFouls), 1),
        ppg,
      },
    });
  }

  const lgTsDenom = 2 * (leagueSums.fga + 0.44 * leagueSums.fta);
  const lgTovDenom = leagueSums.fga + 0.44 * leagueSums.fta + leagueSums.tov;
  const lgOrbDenom = leagueSums.oreb + leagueSums.oppDreb;
  const lgOrtg = leagueSums.poss > 0 ? round((leagueSums.pts / leagueSums.poss) * 100, 1) : null;
  const era = {
    pace: leagueSums.gp > 0 ? round(leagueSums.poss / leagueSums.gp, 1) : null,
    ortg: lgOrtg,
    drtg: lgOrtg,
    tsPct: lgTsDenom > 0 ? round((leagueSums.pts / lgTsDenom) * 100, 1) : null,
    efgPct: leagueSums.fga > 0 ? round(((leagueSums.fgm + 0.5 * leagueSums.tpm) / leagueSums.fga) * 100, 1) : null,
    ftr: leagueSums.fga > 0 ? round((leagueSums.fta / leagueSums.fga) * 100, 1) : null,
    threePtAr: leagueSums.fga > 0 ? round((leagueSums.tpa / leagueSums.fga) * 100, 1) : null,
    tovPct: lgTovDenom > 0 ? round((leagueSums.tov / lgTovDenom) * 100, 1) : null,
    orbPct: lgOrbDenom > 0 ? round((leagueSums.oreb / lgOrbDenom) * 100, 1) : null,
    ppg: leagueSums.gp > 0 ? round(leagueSums.pts / leagueSums.gp, 1) : null,
  };

  teams.sort((a, b) => (b.winPct - a.winPct) || ((b.ppg || 0) - (a.ppg || 0)));

  return {
    seasonYear,
    seasonLabel: seasonLabel(seasonYear),
    source: 'ESPN',
    era,
    teams,
    teamTotalsById,
    teamTotalsByAbbr,
  };
}

function parseEspnPlayerStats(byAthletePages, bundle, reboundSplits = null) {
  const seen = new Set();
  const players = [];

  for (const page of byAthletePages || []) {
    const categoriesMeta = page?.categories || [];
    for (const item of page?.athletes || []) {
      const athlete = item?.athlete || {};
      const athleteId = String(athlete.id || '');
      if (!athleteId || seen.has(athleteId)) continue;
      seen.add(athleteId);

      const { own } = espnCategoryMap(categoriesMeta, item?.categories);
      const gen = own.general || {};
      const off = own.offensive || {};
      const def = own.defensive || {};

      const games = asNumber(gen.gamesPlayed);
      if (games <= 0) continue;

      const teamId = athlete.teamId != null ? String(athlete.teamId) : '';
      const rawAbbr = normalizeTeamAbbr(athlete.teamShortName || '');
      const teamInfo = (teamId && bundle.teamTotalsById?.get(teamId)) || bundle.teamTotalsByAbbr?.get(rawAbbr) || null;
      const team = teamInfo?.abbreviation || rawAbbr || 'TOT';

      const mpg = round(nullableNumber(gen.avgMinutes), 1) ?? 0;
      const mpTot = asNumber(gen.minutes);
      const pts = round(nullableNumber(off.avgPoints), 1) ?? 0;
      const fgm = round(nullableNumber(off.avgFieldGoalsMade), 1);
      const fga = round(nullableNumber(off.avgFieldGoalsAttempted), 1);
      const tpm = round(nullableNumber(off.avgThreePointFieldGoalsMade), 1);
      const tpa = round(nullableNumber(off.avgThreePointFieldGoalsAttempted), 1);
      const ftm = round(nullableNumber(off.avgFreeThrowsMade), 1);
      const fta = round(nullableNumber(off.avgFreeThrowsAttempted), 1);
      const reb = round(nullableNumber(gen.avgRebounds), 1);
      const ast = round(nullableNumber(off.avgAssists), 1);
      const stl = round(nullableNumber(def.avgSteals), 1);
      const blk = round(nullableNumber(def.avgBlocks), 1);
      const tov = round(nullableNumber(off.avgTurnovers), 1);
      const pf = round(nullableNumber(gen.avgFouls), 1);

      const ptsTot = asNumber(off.points);
      const fgmTot = asNumber(off.fieldGoalsMade);
      const fgaTot = asNumber(off.fieldGoalsAttempted);
      const tpmTot = asNumber(off.threePointFieldGoalsMade);
      const tpaTot = asNumber(off.threePointFieldGoalsAttempted);
      const ftaTot = asNumber(off.freeThrowsAttempted);
      const tovTot = asNumber(off.turnovers);

      const tsDenom = 2 * (fgaTot + 0.44 * ftaTot);
      const tsPct = tsDenom > 0 ? round((ptsTot / tsDenom) * 100, 1) : null;
      const efgPct = fgaTot > 0 ? round(((fgmTot + 0.5 * tpmTot) / fgaTot) * 100, 1) : null;
      const threePtAr = fgaTot > 0 ? round((tpaTot / fgaTot) * 100, 1) : null;
      const ftr = fgaTot > 0 ? round((ftaTot / fgaTot) * 100, 1) : null;
      const usgPct = mpTot > 0 && teamInfo?.gp > 0 && teamInfo?.usageDenom > 0
        ? round(100 * (((fgaTot + 0.44 * ftaTot + tovTot) * (teamInfo.gp * 48)) / (mpTot * teamInfo.usageDenom)), 1)
        : null;

      const pace = teamInfo?.pace || bundle.era?.pace || 0;
      let per100 = null;
      let per100Estimated = false;
      if (mpg > 0 && pace > 0) {
        const possessions = pace * (mpg / 48);
        if (possessions > 0) {
          const factor = 100 / possessions;
          per100Estimated = true;
          const scale = (value) => (value === null ? null : round(value * factor, 1));
          per100 = {
            fgm: scale(fgm),
            fga: scale(fga),
            tpm: scale(tpm),
            tpa: scale(tpa),
            ftm: scale(ftm),
            fta: scale(fta),
            oreb: null,
            dreb: null,
            reb: scale(reb),
            ast: scale(ast),
            stl: scale(stl),
            blk: scale(blk),
            tov: scale(tov),
            pf: scale(pf),
            pts: scale(pts),
            ortg: null,
            drtg: null,
          };
        }
      }

      const split = reboundSplits?.get(athleteId) || null;
      const oreb = split?.oreb ?? null;
      const dreb = split?.dreb ?? null;
      const gamesStarted = split?.gamesStarted ?? null;

      if (per100 && per100Estimated && mpg > 0 && pace > 0) {
        const poss = pace * (mpg / 48);
        if (poss > 0) {
          const factor = 100 / poss;
          per100.oreb = oreb === null ? null : round(oreb * factor, 1);
          per100.dreb = dreb === null ? null : round(dreb * factor, 1);
        }
      }

      players.push({
        id: athleteId,
        name: cleanName(athlete.displayName || athlete.shortName || ''),
        team,
        teamLabel: team === 'TOT' ? 'Multiple teams' : team,
        teamLogo: teamLogo(team),
        headshot: athlete.headshot?.href || '',
        age: nullableNumber(athlete.age),
        position: athlete.position?.abbreviation || '',
        games,
        gamesStarted,
        mpg,
        stats: {
          fgm,
          fga,
          fgPct: round(nullableNumber(off.fieldGoalPct), 1),
          tpm,
          tpa,
          tpPct: round(nullableNumber(off.threePointFieldGoalPct), 1),
          ftm,
          fta,
          ftPct: round(nullableNumber(off.freeThrowPct), 1),
          oreb,
          dreb,
          reb,
          ast,
          stl,
          blk,
          tov,
          pf,
          pts,
          efgPct,
          tsPct,
        },
        advanced: {
          per: null,
          tsPct,
          threePtAr,
          ftr,
          orbPct: null,
          drbPct: null,
          trbPct: null,
          astPct: null,
          stlPct: null,
          blkPct: null,
          tovPct: null,
          usgPct,
          ows: null,
          dws: null,
          ws: null,
          ws48: null,
          obpm: null,
          dbpm: null,
          bpm: null,
          vorp: null,
        },
        per100,
        per100Estimated,
      });
    }
  }

  const enriched = bundle?.teamTotalsByAbbr?.size
    ? computeAdvancedLeagueStats(players, bundle.teamTotalsByAbbr, bundle.era)
    : players;
  enriched.sort((a, b) => (b.stats.pts - a.stats.pts) || a.name.localeCompare(b.name));
  return enriched;
}

async function getEspnReboundSplits(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  return cachedFetch(`espn:rebounds:${year}`, 15 * 60_000, 24 * 60 * 60_000, async () => {
    const allRows = [];
    for (let index = 0; index < duoTeams.length; index += 6) {
      const batch = duoTeams.slice(index, index + 6);
      const settled = await Promise.allSettled(
        batch.map(async (team) => {
          const url = `https://www.espn.com/nba/team/stats/_/name/${team.logoCode}/season/${year}/seasontype/2`;
          const html = await fetchText(url, 0, 'ESPN');
          return parseEspnTeamReboundSplits(html);
        }),
      );
      for (const result of settled) {
        if (result.status === 'fulfilled') allRows.push(...result.value);
      }
    }
    return mergeReboundSplits(allRows);
  }, 'ESPN');
}

async function fetchJson(url, source = 'ESPN') {
  const text = await fetchText(url, 0, source);
  try {
    return JSON.parse(text);
  } catch {
    throw new ServiceError(`${source} returned invalid JSON.`, 'INVALID_RESPONSE');
  }
}

function parseEspnSplitsWinLoss(raw) {
  const categories = Array.isArray(raw?.splitCategories) ? raw.splitCategories : [];
  const byResult = categories.find((cat) => cat?.name === 'byResult');
  const splits = Array.isArray(byResult?.splits) ? byResult.splits : [];
  if (!splits.length) return null;

  let wins = 0;
  let losses = 0;
  let found = false;
  for (const entry of splits) {
    const label = String(entry?.displayName || '').trim();
    const gp = Number.parseInt(entry?.stats?.[0] ?? '', 10);
    if (!Number.isFinite(gp) || gp < 0) continue;
    if (/^wins?$/i.test(label)) {
      wins = gp;
      found = true;
    } else if (/^loss(?:es)?$/i.test(label)) {
      losses = gp;
      found = true;
    }
  }
  if (!found || wins + losses <= 0) return null;
  return {
    wins,
    losses,
    winPct: round((wins / (wins + losses)) * 100, 1),
  };
}

const playedRecordCache = new Map();
const PLAYED_RECORD_TTL_MS = 15 * 60_000;

async function getPlayedWinRates(seasonYear, playerIds = []) {
  const year = normalizeSeasonYear(seasonYear);
  const uniqueIds = [...new Set(
    (Array.isArray(playerIds) ? playerIds : [])
      .map((id) => String(id || '').trim())
      .filter((id) => /^\d+$/.test(id)),
  )].slice(0, 120);

  const now = Date.now();
  const records = {};
  const missing = [];

  for (const id of uniqueIds) {
    const key = `${year}:${id}`;
    const entry = playedRecordCache.get(key);
    if (entry && now - entry.storedAt < PLAYED_RECORD_TTL_MS) {
      if (entry.value) records[id] = entry.value;
    } else {
      missing.push(id);
    }
  }

  if (missing.length) {
    await mapLimit(missing, 12, async (id) => {
      try {
        const raw = await fetchJson(
          `${ESPN_STATS_ORIGIN.replace(/\/statistics$/, '')}/athletes/${id}/splits?season=${year}`,
          'ESPN',
        );
        const value = parseEspnSplitsWinLoss(raw);
        playedRecordCache.set(`${year}:${id}`, { value, storedAt: Date.now() });
        if (value) records[id] = value;
      } catch {
        // Leave unavailable so UI displays a dash rather than guessing.
      }
    });
  }

  return { data: { seasonYear: year, records }, fetchedAt: Date.now(), stale: false };
}

const gamelogCache = new Map();
const GAMELOG_CACHE_TTL_MS = 15 * 60_000;

async function getPlayerPeriodStats(seasonYear, playerIds = [], period = 'season') {
  const year = normalizeSeasonYear(seasonYear);
  const safePeriod = String(period || 'season');
  const uniqueIds = [...new Set(
    (Array.isArray(playerIds) ? playerIds : [])
      .map((id) => String(id || '').trim())
      .filter((id) => /^\d+$/.test(id)),
  )].slice(0, 120);

  const now = Date.now();
  const stats = {};
  const missing = [];

  for (const id of uniqueIds) {
    const key = `${year}:${id}`;
    const entry = gamelogCache.get(key);
    if (entry && now - entry.storedAt < GAMELOG_CACHE_TTL_MS) {
      stats[id] = aggregateGamelogPeriod(entry.rows, safePeriod, now);
    } else {
      missing.push(id);
    }
  }

  if (missing.length) {
    await mapLimit(missing, 12, async (id) => {
      try {
        const raw = await fetchJson(
          `${ESPN_STATS_ORIGIN.replace(/\/statistics$/, '')}/athletes/${id}/gamelog?season=${year}`,
          'ESPN',
        );
        const rows = parseEspnGamelogRows(raw);
        const fetchedAt = Date.now();
        gamelogCache.set(`${year}:${id}`, { rows, storedAt: fetchedAt });
        stats[id] = aggregateGamelogPeriod(rows, safePeriod, fetchedAt);
      } catch {
        // Leave missing so UI retains graceful empty handling.
      }
    });
  }

  return { data: { seasonYear: year, period: safePeriod, stats }, fetchedAt: Date.now(), stale: false };
}

const teamScheduleCache = new Map();
const TEAM_SCHEDULE_TTL_MS = 15 * 60_000;

async function getTeamPeriodStats(seasonYear, period = 'season') {
  const year = normalizeSeasonYear(seasonYear);
  const safePeriod = String(period || 'season');
  const now = Date.now();
  const stats = {};
  const missing = [];

  for (const team of duoTeams) {
    const key = `${year}:${team.espnId}`;
    const entry = teamScheduleCache.get(key);
    if (entry && now - entry.storedAt < TEAM_SCHEDULE_TTL_MS) {
      const abbr = normalizeTeamAbbr(team.logoCode.toUpperCase());
      stats[abbr] = aggregateTeamSchedulePeriod(entry.rows, safePeriod, now);
    } else {
      missing.push(team);
    }
  }

  if (missing.length) {
    await mapLimit(missing, 6, async (team) => {
      try {
        const raw = await fetchJson(
          `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${team.espnId}/schedule?season=${year}&seasontype=2`,
          'ESPN',
        );
        const rows = parseEspnTeamScheduleRows(raw, team.espnId);
        const fetchedAt = Date.now();
        teamScheduleCache.set(`${year}:${team.espnId}`, { rows, storedAt: fetchedAt });
        const abbr = normalizeTeamAbbr(team.logoCode.toUpperCase());
        stats[abbr] = aggregateTeamSchedulePeriod(rows, safePeriod, fetchedAt);
      } catch {
        // Leave missing so UI displays graceful empty handling.
      }
    });
  }

  return { data: { seasonYear: year, period: safePeriod, stats }, fetchedAt: Date.now(), stale: false };
}

async function getEspnLeagueBundle(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  return cachedFetch(`espn:league:${year}`, 5 * 60_000, 24 * 60 * 60_000, async () => {
    const [byTeamRaw, standingsResult] = await Promise.all([
      fetchJson(`${ESPN_STATS_ORIGIN}/byteam?season=${year}&seasontype=2&limit=50`, 'ESPN'),
      getStandings(year).catch(() => null),
    ]);
    const bundle = parseEspnLeagueBundle(byTeamRaw, standingsResult?.data || null, year);
    if (!bundle.teams.length) {
      throw new ServiceError('ESPN returned no team stats for this season.', 'EMPTY_RESPONSE');
    }
    return bundle;
  }, 'ESPN');
}

async function getEspnPlayerPages(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  return cachedFetch(`espn:players:${year}`, 5 * 60_000, 24 * 60 * 60_000, async () => {
    const baseUrl = `${ESPN_STATS_ORIGIN}/byathlete?season=${year}&seasontype=2&limit=250&isqualified=false&sort=offensive.avgPoints:desc`;
    const first = await fetchJson(`${baseUrl}&page=1`, 'ESPN');
    const totalPages = Math.min(Math.max(Number(first?.pagination?.pages) || 1, 1), 8);
    if (totalPages === 1) return [first];
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_item, index) =>
        fetchJson(`${baseUrl}&page=${index + 2}`, 'ESPN'),
      ),
    );
    return [first, ...rest];
  }, 'ESPN');
}

function teamAbbreviationFromHref(href = '') {
  const match = String(href).match(/\/teams\/([A-Z0-9]{2,4})\//);
  return match ? match[1] : '';
}

function shortTeamName(name = '') {
  const parts = cleanName(name).split(' ');
  return parts.length > 1 ? parts[parts.length - 1] : cleanName(name);
}

function readBbrRow($, row, fields) {
  const values = {};
  for (const field of fields) {
    const raw = $(row).find(`[data-stat="${field}"]`).first().text().trim();
    values[field] = raw;
  }
  return values;
}

function readTeamMeta($, row) {
  const anchor = $(row).find('[data-stat="team"] a').first();
  const href = anchor.attr('href') || '';
  const name = cleanName($(row).find('[data-stat="team"]').first().text());
  const abbreviation = teamAbbreviationFromHref(href);
  return {
    abbreviation,
    name,
    logo: teamLogo(abbreviation),
  };
}

function parseLeaguePage(html, requestedYear) {
  const $ = cheerio.load(html);
  const seasonYear = normalizeSeasonYear(requestedYear);

  const perGameRows = new Map();
  $('#per_game-team tbody tr').each((_index, row) => {
    const meta = readTeamMeta($, row);
    if (!meta.abbreviation) return;
    perGameRows.set(meta.abbreviation, {
      ...meta,
      gp: asNumber($(row).find('[data-stat="g"]').text()),
      mpg: asNumber($(row).find('[data-stat="mp"]').text()),
      fgm: asNumber($(row).find('[data-stat="fg"]').text()),
      fga: asNumber($(row).find('[data-stat="fga"]').text()),
      fgPct: percentage($(row).find('[data-stat="fg_pct"]').text()),
      tpm: asNumber($(row).find('[data-stat="fg3"]').text()),
      tpa: asNumber($(row).find('[data-stat="fg3a"]').text()),
      tpPct: percentage($(row).find('[data-stat="fg3_pct"]').text()),
      ftm: asNumber($(row).find('[data-stat="ft"]').text()),
      fta: asNumber($(row).find('[data-stat="fta"]').text()),
      ftPct: percentage($(row).find('[data-stat="ft_pct"]').text()),
      oreb: asNumber($(row).find('[data-stat="orb"]').text()),
      dreb: asNumber($(row).find('[data-stat="drb"]').text()),
      reb: asNumber($(row).find('[data-stat="trb"]').text()),
      ast: asNumber($(row).find('[data-stat="ast"]').text()),
      stl: asNumber($(row).find('[data-stat="stl"]').text()),
      blk: asNumber($(row).find('[data-stat="blk"]').text()),
      tov: asNumber($(row).find('[data-stat="tov"]').text()),
      pf: asNumber($(row).find('[data-stat="pf"]').text()),
      ppg: asNumber($(row).find('[data-stat="pts"]').text()),
    });
  });

  const advancedRows = new Map();
  $('#advanced-team tbody tr').each((_index, row) => {
    const meta = readTeamMeta($, row);
    if (!meta.abbreviation) return;
    advancedRows.set(meta.abbreviation, {
      wins: asNumber($(row).find('[data-stat="wins"]').text()),
      losses: asNumber($(row).find('[data-stat="losses"]').text()),
      mov: asNumber($(row).find('[data-stat="mov"]').text()),
      srs: asNumber($(row).find('[data-stat="srs"]').text()),
      ortg: asNumber($(row).find('[data-stat="off_rtg"]').text()),
      drtg: asNumber($(row).find('[data-stat="def_rtg"]').text()),
      netRtg: asNumber($(row).find('[data-stat="net_rtg"]').text()),
      pace: asNumber($(row).find('[data-stat="pace"]').text()),
      ftr: percentage($(row).find('[data-stat="fta_per_fga_pct"]').text()),
      threePtAr: percentage($(row).find('[data-stat="fg3a_per_fga_pct"]').text()),
      tsPct: percentage($(row).find('[data-stat="ts_pct"]').text()),
      efgPct: percentage($(row).find('[data-stat="efg_pct"]').text()),
      tovPct: asNumber($(row).find('[data-stat="tov_pct"]').text()),
      orbPct: asNumber($(row).find('[data-stat="orb_pct"]').text()),
      oppEfgPct: percentage($(row).find('[data-stat="opp_efg_pct"]').text()),
    });
  });

  const teams = [];
  for (const [abbreviation, perGame] of perGameRows) {
    const advanced = advancedRows.get(abbreviation) || {};
    const wins = advanced.wins ?? 0;
    const losses = advanced.losses ?? 0;
    const games = wins + losses || perGame.gp;
    teams.push({
      id: abbreviation,
      abbreviation,
      displayName: perGame.name,
      shortDisplayName: shortTeamName(perGame.name),
      logo: perGame.logo,
      color: '#5c6472',
      wins,
      losses,
      gamesPlayed: games,
      winPct: games > 0 ? round(wins / games, 3) : 0,
      record: `${wins}-${losses}`,
      ppg: perGame.ppg,
      oppPpg: null,
      diff: null,
      ...advanced,
      stats: {
        fgm: perGame.fgm,
        fga: perGame.fga,
        fgPct: perGame.fgPct,
        tpm: perGame.tpm,
        tpa: perGame.tpa,
        tpPct: perGame.tpPct,
        ftm: perGame.ftm,
        fta: perGame.fta,
        ftPct: perGame.ftPct,
        oreb: perGame.oreb,
        dreb: perGame.dreb,
        reb: perGame.reb,
        ast: perGame.ast,
        stl: perGame.stl,
        blk: perGame.blk,
        tov: perGame.tov,
        pf: perGame.pf,
        ppg: perGame.ppg,
      },
    });
  }

  const opponentRows = new Map();
  $('#per_game-opponent tbody tr').each((_index, row) => {
    const meta = readTeamMeta($, row);
    if (!meta.abbreviation) return;
    opponentRows.set(meta.abbreviation, asNumber($(row).find('[data-stat="opp_pts"]').text()));
  });

  for (const team of teams) {
    team.oppPpg = opponentRows.get(team.abbreviation) ?? null;
    if (team.oppPpg !== null) team.diff = round(team.ppg - team.oppPpg, 1);
    const groupInfo = NBA_TEAM_GROUPS[team.abbreviation] || { conf: '', div: '' };
    team.confName = groupInfo.conf;
    team.divisionName = groupInfo.div;
    const s = team.stats || {};
    s.twoPm = s.fgm !== null && s.tpm !== null ? round(s.fgm - s.tpm, 1) : null;
    s.twoPa = s.fga !== null && s.tpa !== null ? round(s.fga - s.tpa, 1) : null;
    s.twoPtPct = s.twoPa > 0 ? round((s.twoPm / s.twoPa) * 100, 1) : null;
    team.astPct = s.fgm > 0 ? round((s.ast / s.fgm) * 100, 1) : null;
    team.astToRatio = s.tov > 0 ? round(s.ast / s.tov, 2) : null;
    team.stocks = s.stl !== null && s.blk !== null ? round(s.stl + s.blk, 1) : null;
    team.ptsPerShot = s.fga > 0 ? round(s.ppg / s.fga, 2) : null;
    Object.assign(team, pythagoreanMetrics(team.ppg, team.oppPpg, team.wins, team.losses));
  }

  const avgRow = $('#advanced-team tfoot tr')
    .filter((_index, row) => $('#advanced-team tfoot tr').eq(_index).text().includes('League Average'))
    .first();
  const fallbackAvg = $('#advanced-team tfoot tr').first();
  const leagueRow = avgRow.length ? avgRow : fallbackAvg;

  const leaguePpg =
    asNumber($('#per_game-team tfoot tr').filter((_index, row) =>
      $('#per_game-team tfoot tr').eq(_index).text().includes('League Average'),
    ).first().find('[data-stat="pts"]').text()) || null;

  const era = {
    pace: asNumber($(leagueRow).find('[data-stat="pace"]').text()),
    ortg: asNumber($(leagueRow).find('[data-stat="off_rtg"]').text()),
    drtg: asNumber($(leagueRow).find('[data-stat="def_rtg"]').text()),
    tsPct: percentage($(leagueRow).find('[data-stat="ts_pct"]').text()),
    efgPct: percentage($(leagueRow).find('[data-stat="efg_pct"]').text()),
    ftr: percentage($(leagueRow).find('[data-stat="fta_per_fga_pct"]').text()),
    threePtAr: percentage($(leagueRow).find('[data-stat="fg3a_per_fga_pct"]').text()),
    tovPct: asNumber($(leagueRow).find('[data-stat="tov_pct"]').text()),
    orbPct: asNumber($(leagueRow).find('[data-stat="orb_pct"]').text()),
    ppg: leaguePpg,
  };

  teams.sort((a, b) => b.winPct - a.winPct || b.ppg - a.ppg);

  return { seasonYear, seasonLabel: seasonLabel(seasonYear), era, teams };
}

async function getLeagueBundle(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  return cachedFetch(`bbr:league:${year}`, 60 * 60_000, 24 * 60 * 60_000, async () => {
    const html = await queuedFetchText(`${BBR_ORIGIN}/leagues/NBA_${year}.html`);
    return parseLeaguePage(html, year);
  });
}

async function getTeamStats(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  if (year === currentSeasonYear()) {
    try {
      const result = await getEspnLeagueBundle(year);
      return {
        ...result,
        data: {
          seasonYear: result.data.seasonYear,
          seasonLabel: result.data.seasonLabel,
          source: result.data.source,
          era: result.data.era,
          teams: result.data.teams,
        },
      };
    } catch {
      // Fall through to Basketball Reference or the offline fallback.
    }
  }
  try {
    const result = await getLeagueBundle(year);
    return {
      ...result,
      data: {
        seasonYear: result.data.seasonYear,
        seasonLabel: result.data.seasonLabel,
        source: 'Basketball Reference',
        era: result.data.era,
        teams: result.data.teams,
      },
    };
  } catch (error) {
    if (error?.status === 404) throw error;
    const fallback = fallbackResult(year, error);
    if (fallback) return fallback;
    throw error;
  }
}

function parsePlayerTable(html, tableId, fields) {
  const $ = cheerio.load(html);
  const rows = new Map();
  $(`#${tableId} tbody tr`).each((_index, row) => {
    const playerCell = $(row).find('[data-stat="name_display"]').first();
    if (!playerCell.length) return;
    const anchor = playerCell.find('a').first();
    const href = anchor.attr('href') || '';
    const idMatch = href.match(/\/players\/[a-z]\/([a-z0-9]+)\.html/);
    const name = cleanName(playerCell.text());
    const team = $(row).find('[data-stat="team_name_abbr"]').first().text().trim();
    const id = idMatch?.[1] || name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const key = `${id}|${team || 'TOT'}`;
    const stats = {};
    for (const field of fields) {
      stats[field] = $(row).find(`[data-stat="${field}"]`).first().text().trim();
    }
    rows.set(key, { id, name, team: team || 'TOT', stats });
  });
  return rows;
}

function betterTotalRow(rows, id) {
  const candidates = [...rows.values()].filter((row) => row.id === id);
  if (!candidates.length) return null;
  return (
    candidates.find((row) => /^\d+TM$/.test(row.team)) ||
    candidates.sort((a, b) => asNumber(b.stats.mp) - asNumber(a.stats.mp))[0]
  );
}

function toPlayerRecord(perGameRow, advancedRow, perPossRow, league) {
  const s = perGameRow.stats;
  const a = advancedRow?.stats || {};
  const p = perPossRow?.stats || {};
  const team = perGameRow.team;
  const displayTeam = /^\d+TM$/.test(team) ? 'TOT' : team;
  const mpg = asNumber(s.mp_per_g);
  const fga = asNumber(s.fga_per_g);
  const fta = asNumber(s.fta_per_g);
  const fgm = asNumber(s.fg_per_g);
  const tpm = asNumber(s.fg3_per_g);
  const pts = asNumber(s.pts_per_g);

  const tsPct =
    percentage(a.ts_pct) ??
    (fga + fta > 0 ? round((pts / (2 * (fga + 0.44 * fta))) * 100, 1) : null);
  const efgPct =
    percentage(s.efg_pct) ??
    (fga > 0 ? round(((fgm + 0.5 * tpm) / fga) * 100, 1) : null);

  let per100 = null;
  let per100Estimated = false;
  if (p.pts_per_poss !== undefined && p.pts_per_poss !== '') {
    per100 = {
      fgm: asNumber(p.fg_per_poss),
      fga: asNumber(p.fga_per_poss),
      tpm: asNumber(p.fg3_per_poss),
      tpa: asNumber(p.fg3a_per_poss),
      ftm: asNumber(p.ft_per_poss),
      fta: asNumber(p.fta_per_poss),
      oreb: asNumber(p.orb_per_poss),
      dreb: asNumber(p.drb_per_poss),
      reb: asNumber(p.trb_per_poss),
      ast: asNumber(p.ast_per_poss),
      stl: asNumber(p.stl_per_poss),
      blk: asNumber(p.blk_per_poss),
      tov: asNumber(p.tov_per_poss),
      pf: asNumber(p.pf_per_poss),
      pts: asNumber(p.pts_per_poss),
      ortg: asNumber(p.off_rtg, null),
      drtg: asNumber(p.def_rtg, null),
    };
  } else if (mpg > 0 && league.era.pace > 0) {
    const possessions = league.era.pace * (mpg / 48);
    if (possessions > 0) {
      const factor = 100 / possessions;
      per100Estimated = true;
      per100 = {
        fgm: round(asNumber(s.fg_per_g) * factor, 1),
        fga: round(asNumber(s.fga_per_g) * factor, 1),
        tpm: round(asNumber(s.fg3_per_g) * factor, 1),
        tpa: round(asNumber(s.fg3a_per_g) * factor, 1),
        ftm: round(asNumber(s.ft_per_g) * factor, 1),
        fta: round(asNumber(s.fta_per_g) * factor, 1),
        oreb: round(asNumber(s.orb_per_g) * factor, 1),
        dreb: round(asNumber(s.drb_per_g) * factor, 1),
        reb: round(asNumber(s.trb_per_g) * factor, 1),
        ast: round(asNumber(s.ast_per_g) * factor, 1),
        stl: round(asNumber(s.stl_per_g) * factor, 1),
        blk: round(asNumber(s.blk_per_g) * factor, 1),
        tov: round(asNumber(s.tov_per_g) * factor, 1),
        pf: round(asNumber(s.pf_per_g) * factor, 1),
        pts: round(pts * factor, 1),
        ortg: null,
        drtg: null,
      };
    }
  }

  return {
    id: perGameRow.id,
    name: perGameRow.name,
    team: displayTeam,
    teamLabel: displayTeam === 'TOT' ? 'Multiple teams' : displayTeam,
    teamLogo: teamLogo(displayTeam),
    age: asNumber(s.age),
    position: s.pos || '',
    games: asNumber(s.games),
    gamesStarted: asNumber(s.games_started),
    mpg: round(mpg, 1),
    stats: {
      fgm: round(asNumber(s.fg_per_g), 1),
      fga: round(fga, 1),
      fgPct: percentage(s.fg_pct),
      tpm: round(tpm, 1),
      tpa: round(asNumber(s.fg3a_per_g), 1),
      tpPct: percentage(s.fg3_pct),
      ftm: round(asNumber(s.ft_per_g), 1),
      fta: round(fta, 1),
      ftPct: percentage(s.ft_pct),
      oreb: round(asNumber(s.orb_per_g), 1),
      dreb: round(asNumber(s.drb_per_g), 1),
      reb: round(asNumber(s.trb_per_g), 1),
      ast: round(asNumber(s.ast_per_g), 1),
      stl: round(asNumber(s.stl_per_g), 1),
      blk: round(asNumber(s.blk_per_g), 1),
      tov: round(asNumber(s.tov_per_g), 1),
      pf: round(asNumber(s.pf_per_g), 1),
      pts: round(pts, 1),
      efgPct,
      tsPct,
    },
    advanced: {
      per: round(asNumber(a.per), 1),
      tsPct: percentage(a.ts_pct),
      threePtAr: percentage(a.fg3a_per_fga_pct),
      ftr: percentage(a.fta_per_fga_pct),
      orbPct: asNumber(a.orb_pct),
      drbPct: asNumber(a.drb_pct),
      trbPct: asNumber(a.trb_pct),
      astPct: asNumber(a.ast_pct),
      stlPct: asNumber(a.stl_pct),
      blkPct: asNumber(a.blk_pct),
      tovPct: asNumber(a.tov_pct),
      usgPct: asNumber(a.usg_pct),
      ows: round(asNumber(a.ows), 1),
      dws: round(asNumber(a.dws), 1),
      ws: round(asNumber(a.ws), 1),
      ws48: round(asNumber(a.ws_per_48), 3),
      obpm: round(asNumber(a.obpm), 1),
      dbpm: round(asNumber(a.dbpm), 1),
      bpm: round(asNumber(a.bpm), 1),
      vorp: round(asNumber(a.vorp), 1),
    },
    per100,
    per100Estimated,
  };
}

function mergePlayerTables(perGameHtml, advancedHtml, perPossHtml, league) {
  const perGameFields = [
    'age',
    'team_name_abbr',
    'pos',
    'games',
    'games_started',
    'mp_per_g',
    'fg_per_g',
    'fga_per_g',
    'fg_pct',
    'fg3_per_g',
    'fg3a_per_g',
    'fg3_pct',
    'ft_per_g',
    'fta_per_g',
    'ft_pct',
    'orb_per_g',
    'drb_per_g',
    'trb_per_g',
    'ast_per_g',
    'stl_per_g',
    'blk_per_g',
    'tov_per_g',
    'pf_per_g',
    'pts_per_g',
    'efg_pct',
  ];
  const advancedFields = [
    'mp',
    'per',
    'ts_pct',
    'fg3a_per_fga_pct',
    'fta_per_fga_pct',
    'orb_pct',
    'drb_pct',
    'trb_pct',
    'ast_pct',
    'stl_pct',
    'blk_pct',
    'tov_pct',
    'usg_pct',
    'ows',
    'dws',
    'ws',
    'ws_per_48',
    'obpm',
    'dbpm',
    'bpm',
    'vorp',
  ];
  const perPossFields = [
    'fg_per_poss',
    'fga_per_poss',
    'fg3_per_poss',
    'fg3a_per_poss',
    'ft_per_poss',
    'fta_per_poss',
    'orb_per_poss',
    'drb_per_poss',
    'trb_per_poss',
    'ast_per_poss',
    'stl_per_poss',
    'blk_per_poss',
    'tov_per_poss',
    'pf_per_poss',
    'pts_per_poss',
    'off_rtg',
    'def_rtg',
  ];

  const perGame = parsePlayerTable(perGameHtml, 'per_game_stats', perGameFields);
  const advanced = advancedHtml
    ? parsePlayerTable(advancedHtml, 'advanced', advancedFields)
    : new Map();
  const perPoss = perPossHtml
    ? parsePlayerTable(perPossHtml, 'per_poss', perPossFields)
    : new Map();

  const ids = [...new Set([...perGame.values()].map((row) => row.id))];
  const players = [];
  for (const id of ids) {
    const row = betterTotalRow(perGame, id);
    if (!row || row.stats.games === '') continue;
    const key = `${id}|${row.team}`;
    const advancedRow = advanced.get(key) || betterTotalRow(advanced, id);
    const perPossRow = perPoss.get(key) || betterTotalRow(perPoss, id);
    players.push(toPlayerRecord(row, advancedRow, perPossRow, league));
  }

  players.sort((a, b) => b.stats.pts - a.stats.pts || a.name.localeCompare(b.name));
  return players;
}

async function getPlayerStats(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  if (year === currentSeasonYear()) {
    try {
      const [bundle, pages, splits] = await Promise.all([
        getEspnLeagueBundle(year),
        getEspnPlayerPages(year),
        getEspnReboundSplits(year).catch(() => null),
      ]);
      const players = parseEspnPlayerStats(pages.data, bundle.data, splits?.data || null);
      if (players.length) {
        return {
          data: {
            seasonYear: bundle.data.seasonYear,
            seasonLabel: bundle.data.seasonLabel,
            source: 'ESPN',
            era: bundle.data.era,
            players,
          },
          fetchedAt: Math.max(bundle.fetchedAt, pages.fetchedAt),
          stale: Boolean(bundle.stale || pages.stale),
          warning: bundle.warning || pages.warning || null,
        };
      }
    } catch {
      // Fall through to Basketball Reference or the offline fallback.
    }
  }
  try {
    const [bundle, tables] = await Promise.all([
      getLeagueBundle(year),
      cachedFetch(`bbr:players:${year}`, 60 * 60_000, 24 * 60 * 60_000, async () => {
        const urls = [
          `${BBR_ORIGIN}/leagues/NBA_${year}_per_game.html`,
          `${BBR_ORIGIN}/leagues/NBA_${year}_advanced.html`,
          `${BBR_ORIGIN}/leagues/NBA_${year}_per_poss.html`,
        ];
        const [perGame, advanced, perPoss] = await Promise.all(
          urls.map(async (url) => {
            try {
              return await queuedFetchText(url);
            } catch (error) {
              if (error instanceof ServiceError && error.status === 404) return '';
              throw error;
            }
          }),
        );
        return { perGame, advanced, perPoss };
      }),
    ]);

    const players = mergePlayerTables(
      tables.data.perGame,
      tables.data.advanced,
      tables.data.perPoss,
      bundle.data,
    );

    return {
      data: {
        seasonYear: bundle.data.seasonYear,
        seasonLabel: bundle.data.seasonLabel,
        source: 'Basketball Reference',
        era: bundle.data.era,
        players,
      },
      fetchedAt: Math.max(bundle.fetchedAt, tables.fetchedAt),
      stale: Boolean(bundle.stale || tables.stale),
      warning: bundle.warning || tables.warning || null,
    };
  } catch (error) {
    if (error?.status === 404) throw error;
    const fallback = fallbackResult(year, error);
    if (fallback) return fallback;
    throw error;
  }
}

function statMap(stats = []) {
  const map = {};
  for (const stat of stats) {
    map[stat.name] = {
      value: stat.value ?? null,
      display: stat.displayValue ?? '',
      label: stat.displayName || stat.name,
    };
  }
  return map;
}

function normalizeStandingsTeam(entry) {
  const team = entry.team || {};
  const stats = statMap(entry.stats);
  const wins = stats.wins?.value ?? 0;
  const losses = stats.losses?.value ?? 0;
  return {
    id: String(team.id || ''),
    abbreviation: team.abbreviation || '',
    displayName: team.displayName || team.name || '',
    shortDisplayName: team.shortDisplayName || team.name || '',
    logo: team.logos?.[0]?.href || teamLogo(team.abbreviation || ''),
    color: '#5c6472',
    wins,
    losses,
    winPct: stats.winPercent?.value ?? (wins + losses ? wins / (wins + losses) : 0),
    gamesBehind: stats.gamesBehind?.value ?? 0,
    seed: stats.playoffSeed?.value ?? 0,
    streak: stats.streak?.display || '',
    ppg: stats.avgPointsFor?.value ?? null,
    oppPpg: stats.avgPointsAgainst?.value ?? null,
    diff: stats.differential?.value ?? null,
    pointDiff: stats.pointDifferential?.value ?? null,
    home: stats.Home?.display || '',
    road: stats.Road?.display || '',
    division: stats['vs. Div.']?.display || '',
    conference: stats['vs. Conf.']?.display || '',
    lastTen: stats['Last Ten Games']?.display || '',
    playoffSeed: stats.playoffSeed?.value ?? 0,
  };
}

function parseStandings(raw, requestedYear) {
  const seasonYear = normalizeSeasonYear(requestedYear);
  const conferences = (raw.children || []).map((child) => ({
    id: String(child.id || ''),
    name: child.name || 'Conference',
    abbreviation: child.abbreviation || '',
    teams: (child.standings?.entries || []).map(normalizeStandingsTeam).sort((a, b) => {
      const seedA = a.seed || 99;
      const seedB = b.seed || 99;
      return seedA - seedB || b.wins - a.wins;
    }),
  }));
  return { seasonYear, seasonLabel: seasonLabel(seasonYear), conferences };
}

async function getStandings(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  const isCurrent = year === currentSeasonYear();
  return cachedFetch(
    `espn:standings:${year}`,
    isCurrent ? 45_000 : 6 * 60 * 60_000,
    24 * 60 * 60_000,
    async () => {
      const response = await fetch(
        `https://site.web.api.espn.com/apis/v2/sports/basketball/nba/standings?season=${year}`,
        {
          headers: {
            accept: 'application/json',
            'accept-language': 'en-US,en;q=0.9',
            'user-agent': USER_AGENT,
          },
        },
      );
      if (!response.ok) {
        throw new ServiceError(
          `The standings service returned an error (${response.status}).`,
          'UPSTREAM_STATUS',
          response.status,
        );
      }
      const raw = await response.json();
      return parseStandings(raw, year);
    },
  );
}

function buildDailyLeaders(gameData, board) {
  const players = [];
  const gameById = new Map((board.games || []).map((game) => [String(game.id), game]));

  for (const game of gameData) {
    const boardGame = gameById.get(String(game.id)) || {};
    const teams = {
      [String(game.away.id)]: game.away,
      [String(game.home.id)]: game.home,
    };
    for (const group of game.players || []) {
      const team = teams[String(group.teamId)] || {};
      const opponent =
        String(team.id) === String(game.away.id) ? game.home : game.away;
      const status = boardGame.status || game.status || {};
      for (const athlete of group.athletes || []) {
        if (!athlete.stats || athlete.didNotPlay) continue;
        const stats = athlete.stats;
        if (!(stats.min > 0)) continue;
        const fga = stats.fga || 0;
        const fta = stats.fta || 0;
        const pts = stats.pts || 0;
        const fgPct = fga > 0 ? (stats.fgm / fga) * 100 : null;
        const fantasy =
          pts * 1 +
          (stats.reb || 0) * 1.2 +
          (stats.ast || 0) * 1.5 +
          (stats.stl || 0) * 3 +
          (stats.blk || 0) * 3 +
          (stats.tpm || 0) * 0.5 -
          (stats.tov || 0) * 1;
        players.push({
          ...athlete,
          ...athlete.stats,
          teamId: String(group.teamId),
          teamAbbreviation: team.abbreviation || group.teamAbbreviation || '',
          teamName: team.displayName || group.teamName || '',
          teamLogo: team.logo || group.teamLogo || '',
          teamColor: team.color || '#5c6472',
          opponentAbbreviation: opponent.abbreviation || '',
          opponentName: opponent.displayName || '',
          gameId: String(game.id),
          gameStatus: status.detail || status.shortDetail || '',
          gameState: status.state || '',
          fgPct,
          fantasy: Math.round(fantasy * 10) / 10,
          fta,
          fga,
        });
      }
    }
  }

  const categoryDefs = [
    { id: 'pts', label: 'Points', abbreviation: 'PTS', value: (p) => p.pts, format: 'int' },
    { id: 'reb', label: 'Rebounds', abbreviation: 'REB', value: (p) => p.reb, format: 'int' },
    { id: 'ast', label: 'Assists', abbreviation: 'AST', value: (p) => p.ast, format: 'int' },
    { id: 'stl', label: 'Steals', abbreviation: 'STL', value: (p) => p.stl, format: 'int' },
    { id: 'blk', label: 'Blocks', abbreviation: 'BLK', value: (p) => p.blk, format: 'int' },
    { id: 'tpm', label: 'Threes', abbreviation: '3PM', value: (p) => p.tpm, format: 'int' },
    { id: 'ftm', label: 'Free throws', abbreviation: 'FTM', value: (p) => p.ftm, format: 'int' },
    {
      id: 'fgPct',
      label: 'Field-goal %',
      abbreviation: 'FG%',
      value: (p) => p.fgPct,
      format: 'pct',
      qualifies: (p) => p.fga >= 4,
    },
    {
      id: 'fantasy',
      label: 'Fantasy score',
      abbreviation: 'FPTS',
      value: (p) => p.fantasy,
      format: 'decimal',
    },
    { id: 'tov', label: 'Turnovers', abbreviation: 'TOV', value: (p) => p.tov, format: 'int' },
  ];

  const leaders = {};
  const categories = [];
  for (const category of categoryDefs) {
    const pool = category.qualifies ? players.filter(category.qualifies) : players;
    const sorted = pool
      .filter((player) => {
        const value = category.value(player);
        return Number.isFinite(value) && value > 0;
      })
      .sort((a, b) => category.value(b) - category.value(a))
      .slice(0, 12)
      .map((player, index) => ({
        rank: index + 1,
        id: player.id,
        name: player.name,
        shortName: player.shortName || player.name,
        headshot: player.headshot || '',
        jersey: player.jersey || '',
        position: player.position || '',
        teamId: player.teamId,
        teamAbbreviation: player.teamAbbreviation,
        teamName: player.teamName,
        teamLogo: player.teamLogo,
        teamColor: player.teamColor,
        opponentAbbreviation: player.opponentAbbreviation,
        gameId: player.gameId,
        gameStatus: player.gameStatus,
        gameState: player.gameState,
        value: Math.round(category.value(player) * 10) / 10,
        display:
          category.format === 'pct'
            ? `${category.value(player).toFixed(1)}%`
            : category.format === 'decimal'
              ? category.value(player).toFixed(1)
              : String(Math.round(category.value(player))),
        statLine: {
          pts: player.pts,
          reb: player.reb,
          ast: player.ast,
          stl: player.stl,
          blk: player.blk,
          tpm: player.tpm,
          ftm: player.ftm,
          tov: player.tov,
          fgm: player.fgm,
          fga: player.fga,
          min: player.min,
        },
        fgPct: player.fgPct,
      }));
    leaders[category.id] = sorted;
    categories.push({ id: category.id, label: category.label, abbreviation: category.abbreviation });
  }

  const liveGames = (board.games || []).filter((game) => game.status?.state === 'in').length;
  return {
    date: board.date || '',
    seasonYear: board.seasonYear || null,
    seasonLabel: board.seasonLabel || '',
    gamesCount: gameData.length,
    liveGames,
    playersCount: players.length,
    categories,
    leaders,
  };
}

async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      try {
        results[index] = await task(items[index], index);
      } catch {
        results[index] = null;
      }
    }
  });
  await Promise.all(workers);
  return results;
}

async function getDailyLeaders(date) {
  const safeDate = typeof date === 'string' && /^\d{8}$/.test(date) ? date : '';
  const key = `daily:leaders:${safeDate || 'current'}`;
  return cachedFetch(key, 30_000, 12 * 60_000, async () => {
    const board = await getScoreboard(safeDate);
    const started = (board.data.games || []).filter((game) => game.status?.state !== 'pre');
    const summaries = await mapLimit(started, 6, async (game) => {
      try {
        const summary = await getGame(game.id);
        return summary.data;
      } catch {
        return null;
      }
    });
    return buildDailyLeaders(summaries.filter(Boolean), board.data);
  });
}

function getCupStandings() {
  return cachedFetch('espn:nba-cup', 60_000, 72 * 60 * 60_000, async () =>
    parseCupStandings(await fetchText('https://www.espn.com/nba/standings/_/view/nba-cup', 0, 'ESPN')));
}

const CUP_ROUNDS = {
  2026: [
    { name: 'Quarterfinals', dates: ['20261204', '20261205'] },
    { name: 'Semifinals', dates: ['20261208', '20261209'] },
    { name: 'Championship', dates: ['20261211'] },
  ],
};

async function getCupKnockout(year) {
  const rounds = CUP_ROUNDS[Number(year)] || [];
  const boards = await Promise.all(rounds.map(async ({ name, dates }) => {
    const results = await Promise.allSettled(dates.map((date) => getScoreboard(date)));
    const games = results.flatMap((result) => result.status === 'fulfilled'
      ? result.value.data.games.filter((game) => game.cupNote && !/group play/i.test(game.cupNote))
      : []);
    return { name, dates, games, incomplete: results.some((result) => result.status === 'rejected' || result.value.stale) };
  }));
  return { data: boards, fetchedAt: Date.now(), stale: boards.some(({ incomplete }) => incomplete) };
}

async function getDuoStats(seasonYear) {
  const year = normalizeSeasonYear(seasonYear);
  const results = [];
  // Keep request concurrency bounded when loading the full league.
  for (let index = 0; index < duoTeams.length; index += 6) {
    const batch = duoTeams.slice(index, index + 6);
    results.push(...await Promise.allSettled(batch.map((team) =>
      cachedFetch(`duo:${year}:${team.espnId}`, 3_600_000, 86_400_000, async () => {
        const url = `https://www.espn.com/nba/team/stats/_/name/${team.logoCode}/season/${year}/seasontype/2`;
        return parseTeamDuoStats(await fetchText(url, 0, 'ESPN'), year, team);
      }, 'ESPN'),
    )));
  }
  const available = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
  if (!available.length) {
    throw new ServiceError('ESPN team stats are unavailable for this season. Try again later.', 'DUO_UNAVAILABLE');
  }
  const stale = available.some((result) => result.stale);
  return {
    data: {
      teams: available.map(({ data }) => data),
      missingTeams: duoTeams.filter((_, index) => results[index].status === 'rejected').map(({ name }) => name),
      source: 'ESPN',
    },
    fetchedAt: Math.min(...available.map((result) => result.fetchedAt)),
    stale,
    warning: stale ? 'Some teams are using cached ESPN stats.' : null,
  };
}

module.exports = {
  getCupStandings,
  getCupKnockout,
  getTeamStats,
  getTeamPeriodStats,
  getPlayerStats,
  getPlayedWinRates,
  getPlayerPeriodStats,
  getDuoStats,
  getStandings,
  getDailyLeaders,
  buildDailyLeaders,
  _internal: {
    normalizeSeasonYear,
    currentSeasonYear,
    seasonLabel,
    normalizeTeamAbbr,
    parseLeaguePage,
    parseEspnLeagueBundle,
    parseEspnPlayerStats,
    parseEspnSplitsWinLoss,
    parsePlayerTable,
    mergePlayerTables,
    parseStandings,
    buildDailyLeaders,
  },
};
