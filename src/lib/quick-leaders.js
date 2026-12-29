import { buildGameAnalytics, playerGameAdvanced, sortBoxPlayers } from './advanced.js';

export const OVERLAY_PREFS_KEY = 'fullcourt.videoStatsOverlayPrefs';

export const ALL_LEADER_CATEGORIES = [
  { key: 'pts', label: 'PTS', name: 'Points', digits: 0, defaultOn: true },
  { key: 'reb', label: 'REB', name: 'Rebounds', digits: 0, defaultOn: true },
  { key: 'ast', label: 'AST', name: 'Assists', digits: 0, defaultOn: true },
  { key: 'stl', label: 'STL', name: 'Steals', digits: 0, defaultOn: true },
  { key: 'blk', label: 'BLK', name: 'Blocks', digits: 0, defaultOn: true },
  { key: 'tov', label: 'TOV', name: 'Turnovers', digits: 0, defaultOn: true },
  { key: 'gmSc', label: 'GmSc', name: 'Game Score', digits: 1, defaultOn: true },
  { key: 'fpts', label: 'FPTS', name: 'Fantasy Score', digits: 1, defaultOn: false },
  { key: 'tpm', label: '3PM', name: '3-Pointers Made', digits: 0, defaultOn: false },
  { key: 'fgm', label: 'FGM', name: 'Field Goals Made', digits: 0, defaultOn: false },
  { key: 'ftm', label: 'FTM', name: 'Free Throws Made', digits: 0, defaultOn: false },
  { key: 'oreb', label: 'OREB', name: 'Offensive Rebounds', digits: 0, defaultOn: false },
  { key: 'dreb', label: 'DREB', name: 'Defensive Rebounds', digits: 0, defaultOn: false },
  { key: 'pf', label: 'PF', name: 'Personal Fouls', digits: 0, defaultOn: false },
  { key: 'min', label: 'MIN', name: 'Minutes', digits: 0, defaultOn: false },
  { key: 'plusMinus', label: '+/-', name: 'Plus / Minus', digits: 0, signed: true, defaultOn: false },
  { key: 'tsPct', label: 'TS%', name: 'True Shooting %', digits: 1, suffix: '%', minFga: 4, defaultOn: false },
  { key: 'efgPct', label: 'eFG%', name: 'Effective FG%', digits: 1, suffix: '%', minFga: 4, defaultOn: false },
  { key: 'usgPct', label: 'USG%', name: 'Usage Rate', digits: 1, suffix: '%', minMinutes: 5, defaultOn: false },
  { key: 'pie', label: 'PIE', name: 'Player Impact Est.', digits: 1, minMinutes: 5, defaultOn: false },
];

export const DEFAULT_LEADER_KEYS = ALL_LEADER_CATEGORIES.filter((c) => c.defaultOn).map((c) => c.key);

export const OVERLAY_STAT_PRESETS = [
  { id: 'default', label: 'Default (7)', keys: DEFAULT_LEADER_KEYS },
  { id: 'shooting', label: 'Core + Shooting', keys: ['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'gmSc', 'tpm', 'fgm', 'ftm', 'tsPct', 'efgPct'] },
  { id: 'advanced', label: 'Advanced', keys: ['pts', 'reb', 'ast', 'tov', 'gmSc', 'fpts', 'tsPct', 'efgPct', 'usgPct', 'pie', 'plusMinus'] },
  { id: 'all', label: 'All', keys: ALL_LEADER_CATEGORIES.map((c) => c.key) },
];

export const DEFAULT_OVERLAY_PREFS = {
  mode: 'leaders',
  statKeys: DEFAULT_LEADER_KEYS,
  opacity: 0.58,
  boxView: 'traditional',
  boxTeam: 'away',
  position: null,
};

function sanitizePosition(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const rx = Number(pos.rx);
  const ry = Number(pos.ry);
  if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
  return {
    rx: Math.min(1, Math.max(0, rx)),
    ry: Math.min(1, Math.max(0, ry)),
  };
}

export function loadOverlayPrefs() {
  try {
    const raw = window.localStorage.getItem(OVERLAY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_OVERLAY_PREFS };
    const parsed = JSON.parse(raw);
    const validKeys = new Set(ALL_LEADER_CATEGORIES.map((c) => c.key));
    const statKeys = Array.isArray(parsed.statKeys)
      ? parsed.statKeys.filter((k) => validKeys.has(k))
      : DEFAULT_LEADER_KEYS;
    const opacity = Number(parsed.opacity);
    return {
      mode: parsed.mode === 'boxscore' ? 'boxscore' : 'leaders',
      statKeys: statKeys.length ? statKeys : DEFAULT_LEADER_KEYS,
      opacity: Number.isFinite(opacity) ? Math.min(0.92, Math.max(0.28, opacity)) : DEFAULT_OVERLAY_PREFS.opacity,
      boxView: parsed.boxView === 'advanced' ? 'advanced' : 'traditional',
      boxTeam: parsed.boxTeam === 'home' ? 'home' : 'away',
      position: sanitizePosition(parsed.position),
    };
  } catch {
    return { ...DEFAULT_OVERLAY_PREFS };
  }
}

export function saveOverlayPrefs(prefs) {
  try {
    window.localStorage.setItem(OVERLAY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors inside restricted contexts.
  }
}

function roundOne(value) {
  return Math.round(value * 10) / 10;
}

function computeGameFantasy(stats) {
  return roundOne(
    (Number(stats.pts) || 0) * 1 +
    (Number(stats.reb) || 0) * 1.2 +
    (Number(stats.ast) || 0) * 1.5 +
    (Number(stats.stl) || 0) * 3 +
    (Number(stats.blk) || 0) * 3 +
    (Number(stats.tpm) || 0) * 0.5 -
    (Number(stats.tov) || 0) * 1,
  );
}

function shortPlayerLabel(player) {
  const raw = String(player?.shortName || player?.name || '').trim();
  if (!raw) return '—';
  if (/^[A-Z]\.\s/.test(raw)) return raw;
  const parts = raw.split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
  return raw;
}

function metricValueForEntry(entry, cat) {
  const s = entry.stats;
  if (cat.minFga && (Number(s.fga) || 0) < cat.minFga) return null;
  if (cat.minMinutes && (Number(s.min) || 0) < cat.minMinutes) return null;
  if (cat.key === 'gmSc') return entry.gameScore;
  if (cat.key === 'fpts') return entry.fantasyScore;
  if (cat.key === 'tsPct') return entry.tsPct;
  if (cat.key === 'efgPct') return entry.efgPct;
  if (cat.key === 'usgPct') return entry.usgPct;
  if (cat.key === 'pie') return entry.pie;
  const raw = Number(s[cat.key]);
  return Number.isFinite(raw) ? raw : null;
}

function leaderForTeam(entries, cat) {
  let maxVal = null;
  let tied = [];
  for (const entry of entries) {
    const val = metricValueForEntry(entry, cat);
    if (!Number.isFinite(val)) continue;
    if (maxVal === null || val > maxVal + 1e-6) {
      maxVal = val;
      tied = [entry];
    } else if (Math.abs(val - maxVal) <= 1e-6) {
      tied.push(entry);
    }
  }
  if (!tied.length || maxVal === null) return null;
  if (!cat.signed && cat.key !== 'gmSc' && cat.key !== 'fpts' && cat.key !== 'pie' && maxVal <= 0) return null;

  const first = tied[0];
  const base = cat.digits > 0 ? maxVal.toFixed(cat.digits) : String(Math.round(maxVal));
  const prefix = cat.signed && maxVal > 0 ? '+' : '';
  const displayValue = `${prefix}${base}${cat.suffix || ''}`;
  return {
    value: maxVal,
    display: displayValue,
    name: first.player.name,
    shortName: shortPlayerLabel(first.player),
    extraTies: tied.length - 1,
    allNames: tied.map((e) => e.player.name).join(', '),
  };
}

function buildTeamEntries(context, gameTotals) {
  if (!context) return [];
  const sorted = sortBoxPlayers(context.players || []);
  const entries = [];
  for (const player of sorted) {
    if (!player?.stats || player.didNotPlay) continue;
    if (!(Number(player.stats.min) > 0)) continue;
    const adv = playerGameAdvanced(player.stats, context, gameTotals);
    entries.push({
      player,
      shortName: shortPlayerLabel(player),
      stats: player.stats,
      fantasyScore: computeGameFantasy(player.stats),
      gameScore: adv?.gameScore ?? null,
      tsPct: adv?.ts ?? null,
      efgPct: adv?.efg ?? null,
      usgPct: adv?.usg ?? null,
      astPct: adv?.astPct ?? null,
      rebPct: adv?.rebPct ?? null,
      pie: adv?.pie ?? null,
    });
  }
  return entries;
}

export function buildQuickGameLeaders(game, enabledKeys = DEFAULT_LEADER_KEYS) {
  if (!game?.away || !game?.home) return null;
  const analytics = buildGameAnalytics(game);
  const awayCtx = analytics.contexts?.[game.away.id];
  const homeCtx = analytics.contexts?.[game.home.id];
  const awayPlayers = buildTeamEntries(awayCtx, analytics.gameTotals);
  const homePlayers = buildTeamEntries(homeCtx, analytics.gameTotals);

  const keySet = new Set(Array.isArray(enabledKeys) && enabledKeys.length ? enabledKeys : DEFAULT_LEADER_KEYS);
  const selectedCats = ALL_LEADER_CATEGORIES.filter((cat) => keySet.has(cat.key));

  const rows = selectedCats.map((cat) => ({
    key: cat.key,
    label: cat.label,
    away: leaderForTeam(awayPlayers, cat),
    home: leaderForTeam(homePlayers, cat),
  }));

  return {
    id: game.id,
    state: game.status?.state || 'pre',
    status: game.status?.shortDetail || game.status?.detail || '',
    away: {
      id: game.away.id,
      abbreviation: game.away.abbreviation || '',
      score: game.away.score,
      logo: game.away.logo || '',
      players: awayPlayers,
      totals: awayCtx?.values || {},
      teamAdvanced: analytics.teamAdvanced?.[game.away.id] || {},
    },
    home: {
      id: game.home.id,
      abbreviation: game.home.abbreviation || '',
      score: game.home.score,
      logo: game.home.logo || '',
      players: homePlayers,
      totals: homeCtx?.values || {},
      teamAdvanced: analytics.teamAdvanced?.[game.home.id] || {},
    },
    hasAnyStat: awayPlayers.length > 0 || homePlayers.length > 0,
    rows,
  };
}
