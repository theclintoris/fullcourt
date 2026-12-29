import { currentSeasonYear } from './season.js';
import { ALL_TIME } from './stat-groups.js';

export class ApiError extends Error {
  constructor(message, code = 'UNKNOWN', detail = '') {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.detail = detail;
  }
}

export function hasDesktopBridge() {
  return typeof window !== 'undefined' && Boolean(window.fullcourt);
}

function getBridge() {
  if (!hasDesktopBridge()) {
    throw new ApiError(
      'The FullCourt desktop bridge is unavailable. Launch the packaged app or run Electron.',
      'NO_BRIDGE',
    );
  }
  return window.fullcourt;
}

function decodeResponse(response) {
  if (!response?.ok) {
    throw new ApiError(
      response?.error?.message || 'NBA data is unavailable right now.',
      response?.error?.code || 'UNKNOWN',
    );
  }

  return { data: response.data, meta: response.meta || null };
}

async function unwrap(promise) {
  let response;
  try {
    response = await promise;
  } catch (error) {
    throw new ApiError(
      'FullCourt could not reach the desktop data service. Try again in a moment.',
      'BRIDGE_FAILURE',
      error instanceof Error ? error.message : String(error),
    );
  }

  return decodeResponse(response);
}

export function fetchScoreboard(dateKey) {
  const digits = String(dateKey || '').replace(/-/g, '');
  return unwrap(getBridge().scoreboard(digits || null));
}

export function fetchGame(gameId) {
  return unwrap(getBridge().game(String(gameId)));
}

export function fetchPlayer(playerId, seasonYear) {
  return unwrap(getBridge().player(String(playerId), seasonYear));
}

export function fetchPlayerGames(playerId, seasonYear) {
  return unwrap(getBridge().playerGames(String(playerId), seasonYear));
}

export function fetchTeamStats(seasonYear) {
  return unwrap(getBridge().teamStats(seasonYear));
}

export function fetchTeamPeriodStats(seasonYear, period) {
  return unwrap(getBridge().teamPeriodStats(seasonYear, period));
}

export function fetchPlayerStats(seasonYear) {
  return unwrap(getBridge().playerStats(seasonYear));
}

export function fetchPlayedWinRates(seasonYear, playerIds) {
  return unwrap(getBridge().playedWinRates(seasonYear, playerIds));
}

export function fetchPlayerPeriodStats(seasonYear, playerIds, period) {
  return unwrap(getBridge().playerPeriodStats(seasonYear, playerIds, period));
}

const duoArchives = import.meta.glob('../data/duo-seasons/*.json', { import: 'default' });
const archiveSeasons = Object.entries(duoArchives).map(([path, load]) => [
  Number(path.match(/(\d{4})\.json$/)[1]), load,
]);
const lastArchiveYear = Math.max(...archiveSeasons.map(([year]) => year));

function withSeason(teams, year) {
  return teams.map((team) => [...team, year]);
}

export async function fetchDuoStats(seasonYear) {
  if (seasonYear === ALL_TIME) {
    const seasons = await Promise.all(archiveSeasons.map(async ([year, load]) => withSeason(await load(), year)));
    return { data: { teams: seasons.flat(), source: 'Basketball Reference', through: lastArchiveYear }, meta: null };
  }
  const archived = duoArchives[`../data/duo-seasons/${seasonYear}.json`];
  if (archived) {
    return { data: { teams: withSeason(await archived(), seasonYear), source: 'Basketball Reference' }, meta: null };
  }
  const { data, meta } = await unwrap(getBridge().duoStats(seasonYear));
  return { data: { ...data, teams: withSeason(data.teams, seasonYear) }, meta };
}

export async function fetchRecentGroupStats() {
  const current = currentSeasonYear();
  const teams = [];
  const incomplete = [];
  let stale = false;
  // Load each season separately to keep the native ESPN requests bounded.
  for (let year = lastArchiveYear + 1; year <= current; year += 1) {
    try {
      const { data, meta } = await fetchDuoStats(year);
      teams.push(...data.teams);
      if (data.missingTeams.length) incomplete.push(year);
      stale ||= Boolean(meta?.stale);
    } catch {
      incomplete.push(year);
    }
  }
  return { data: { teams, incomplete, stale }, meta: null };
}

export function fetchStandings(seasonYear) {
  return unwrap(getBridge().standings(seasonYear));
}

export function fetchCupStandings() {
  return unwrap(getBridge().cupStandings());
}

export function fetchCupKnockout(year) {
  return unwrap(getBridge().cupKnockout(year));
}

export function fetchDailyLeaders(dateKey) {
  const digits = String(dateKey || '').replace(/-/g, '');
  return unwrap(getBridge().dailyLeaders(digits || null));
}

export function hasRecordsBridge() {
  return hasDesktopBridge() && typeof window.fullcourt.records === 'function';
}

export function fetchRecords() {
  return unwrap(getBridge().records());
}

export function refreshRecords() {
  return unwrap(getBridge().refreshRecords());
}

export function onRecordsUpdated(listener) {
  if (!hasRecordsBridge() || typeof window.fullcourt.onRecordsUpdated !== 'function') {
    return () => {};
  }
  return window.fullcourt.onRecordsUpdated((response) => {
    try {
      listener(decodeResponse(response));
    } catch {
      // A background update should never break the open record book.
    }
  });
}

export function onRecordsSyncError(listener) {
  if (!hasRecordsBridge() || typeof window.fullcourt.onRecordsSyncError !== 'function') {
    return () => {};
  }
  return window.fullcourt.onRecordsSyncError((response) => {
    listener(response?.error?.message || 'Records sync failed.');
  });
}

export function windowControls() {
  if (!hasDesktopBridge()) return null;
  return window.fullcourt.windowControls;
}

export function prefetchPlayer(playerId, seasonYear) {
  if (!hasDesktopBridge() || !playerId) return;
  // These promises feed the main-process cache. Failures are intentionally
  // ignored: hover should never surface an error.
  getBridge().player(String(playerId), seasonYear).catch(() => {});
  getBridge().playerGames(String(playerId), seasonYear).catch(() => {});
}

export function fetchVideoSettings() {
  return unwrap(getBridge().video.settings());
}

export function saveVideoSettings(manifestUrl) {
  return unwrap(getBridge().video.saveSettings({ manifestUrl }));
}

export function fetchVideoCatalog(force = false) {
  return unwrap(getBridge().video.catalog(force));
}

export function fetchVideoStreams(itemId, type = 'sport', force = false) {
  return unwrap(getBridge().video.streams(String(itemId), type, force));
}

export function fetchVideoMeta(itemId, type = 'sport', force = false) {
  return unwrap(getBridge().video.meta(String(itemId), type, force));
}

export function openExternalStream(url) {
  return unwrap(getBridge().video.openExternal(String(url)));
}
