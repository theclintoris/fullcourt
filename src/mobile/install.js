import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import bundledRecords from '../data/records.json';

const REQUEST_TIMEOUT_MS = 22_000;
const nativeGameAlerts = registerPlugin('GameAlerts');

function abortError() {
  return new DOMException('The request was aborted.', 'AbortError');
}

function installNativeFetch() {
  if (window.__fullcourtFetchBridge) return;
  window.__fullcourtFetchBridge = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (!/^https?:\/\//i.test(url)) return originalFetch(input, init);

    if (init.signal?.aborted) throw abortError();

    const controller = new AbortController();
    const abort = () => controller.abort();
    init.signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);

    try {
      const headers = {};
      new Headers(init.headers || {}).forEach((value, key) => {
        headers[key] = value;
      });

      const result = await CapacitorHttp.request({
        url,
        method: (init.method || 'GET').toUpperCase(),
        headers,
        data: init.body ?? undefined,
        responseType: 'text',
        connectTimeout: REQUEST_TIMEOUT_MS,
        readTimeout: REQUEST_TIMEOUT_MS,
      });

      if (controller.signal.aborted) throw abortError();

      const responseHeaders = {};
      for (const [key, value] of Object.entries(result.headers || {})) {
        responseHeaders[key] = Array.isArray(value) ? value.join(', ') : String(value);
      }

      // CapacitorHttp parses JSON responses into objects even when responseType
      // is "text". The services expect a real Response and call .json(), so
      // serialize objects back into a JSON string before constructing it.
      const body =
        typeof result.data === 'string'
          ? result.data
          : result.data == null
            ? ''
            : JSON.stringify(result.data);

      return new Response(body, {
        status: result.status || 200,
        headers: responseHeaders,
      });
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', abort);
    }
  };
}

function normalizeError(error) {
  if (!error) return { code: 'UNEXPECTED', message: 'Something went wrong while loading NBA data.' };
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return { code: 'TIMEOUT', message: 'The NBA data service took too long to respond.' };
  }
  return {
    code: error.code || 'UNEXPECTED',
    message: error.message || 'Something went wrong while loading NBA data.',
  };
}

async function call(loader) {
  try {
    const result = await loader();
    return {
      ok: true,
      data: result?.data ?? result,
      meta: {
        fetchedAt: result?.fetchedAt || Date.now(),
        stale: Boolean(result?.stale),
        warning: result?.warning || null,
        refreshing: Boolean(result?.refreshing),
        lastAttempt: result?.lastAttempt || null,
      },
    };
  } catch (error) {
    return { ok: false, error: normalizeError(error) };
  }
}

const noop = () => Promise.resolve();
const noopUnsubscribe = () => {};

function createRecordsBridge(service) {
  const snapshotKey = 'fullcourt.records.snapshot';
  const stateKey = 'fullcourt.records.state';
  const read = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  };
  const storage = {
    readState: () => read(stateKey) || {},
    loadSnapshot: () => read(snapshotKey) || bundledRecords,
    hasSnapshot: () => Boolean(read(snapshotKey)),
    writeSnapshot: (data) => localStorage.setItem(snapshotKey, JSON.stringify(data)),
    writeState: (data) => localStorage.setItem(stateKey, JSON.stringify(data)),
  };

  const events = new EventTarget();
  const subscribe = (name, callback) => {
    const listener = (event) => callback(event.detail);
    events.addEventListener(name, listener);
    return () => events.removeEventListener(name, listener);
  };
  const sync = async (loader) => {
    const result = await call(loader);
    events.dispatchEvent(new CustomEvent(result.ok ? 'updated' : 'syncerror', { detail: result }));
    return result;
  };

  void sync(() => service.syncOnLaunch(storage));
  return {
    records: () => call(() => service.getRecords(storage)),
    refreshRecords: () => sync(() => service.refreshRecords(storage, { force: true })),
    onRecordsUpdated: (callback) => subscribe('updated', callback),
    onRecordsSyncError: (callback) => subscribe('syncerror', callback),
  };
}

function createVideoBridge(services) {
  const storageKey = 'fullcourt.video.manifestUrl';
  const readUrl = () => {
    try {
      return localStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  };
  const info = () => {
    const url = readUrl();
    return { configured: Boolean(url), maskedUrl: services.maskManifestUrl(url) };
  };
  return {
    settings: () => Promise.resolve({ ok: true, data: info(), meta: null }),
    saveSettings: (payload = {}) => {
      try {
        const next = payload.manifestUrl ? services.normalizeManifestUrl(payload.manifestUrl) : '';
        if (next) localStorage.setItem(storageKey, next);
        else localStorage.removeItem(storageKey);
        return Promise.resolve({ ok: true, data: info(), meta: null });
      } catch (error) {
        return Promise.resolve({
          ok: false,
          error: { code: 'INVALID_MANIFEST', message: error.message || 'Invalid manifest URL.' },
        });
      }
    },
    catalog: (force) => call(() => services.getVideoCatalog(readUrl(), { force: Boolean(force) })),
    streams: (itemId, type, force) =>
      call(() => services.getVideoStreams(readUrl(), itemId, type, { force: Boolean(force) })),
    meta: (itemId, type, force) =>
      call(() => services.getVideoMeta(readUrl(), itemId, type, { force: Boolean(force) })),
    openExternal: (url) => {
      if (!/^https:\/\//i.test(String(url || ''))) {
        return Promise.resolve({ ok: false, error: { code: 'INVALID_URL', message: 'Only https:// stream links can be opened externally.' } });
      }
      window.open(url, '_blank', 'noopener,noreferrer');
      return Promise.resolve({ ok: true, data: { opened: true }, meta: null });
    },
  };
}

export async function installMobileBridge() {
  if (typeof window === 'undefined' || window.fullcourt) return false;
  if (!Capacitor.isNativePlatform()) return false;

  installNativeFetch();
  const { default: services } = await import('./generated-service.js');

  window.fullcourt = {
    gameAlerts: {
      settings: () => nativeGameAlerts.settings(),
      save: (preferences) => nativeGameAlerts.save(preferences),
    },
    video: createVideoBridge(services),
    scoreboard: (date) => call(() => services.getScoreboard(date)),
    game: (gameId) => call(() => services.getGame(gameId)),
    player: (playerId, seasonYear) => call(() => services.getPlayer(playerId, seasonYear)),
    playerGames: (playerId, seasonYear) =>
      call(() => services.getPlayerGames(playerId, seasonYear)),
    teamStats: (seasonYear) => call(() => services.getTeamStats(seasonYear)),
    teamPeriodStats: (seasonYear, period) =>
      call(() => services.getTeamPeriodStats(seasonYear, period)),
    playerStats: (seasonYear) => call(() => services.getPlayerStats(seasonYear)),
    playedWinRates: (seasonYear, playerIds) =>
      call(() => services.getPlayedWinRates(seasonYear, playerIds)),
    playerPeriodStats: (seasonYear, playerIds, period) =>
      call(() => services.getPlayerPeriodStats(seasonYear, playerIds, period)),
    duoStats: (seasonYear) => call(() => services.getDuoStats(seasonYear)),
    standings: (seasonYear) => call(() => services.getStandings(seasonYear)),
    cupStandings: () => call(services.getCupStandings),
    cupKnockout: (year) => call(() => services.getCupKnockout(year)),
    dailyLeaders: (date) => call(() => services.getDailyLeaders(date)),
    ...createRecordsBridge(services.createRecordsService()),
    windowControls: {
      minimize: noop,
      toggleMaximize: noop,
      close: noop,
      isMaximized: () => Promise.resolve(false),
      onMaximizedChange: () => noopUnsubscribe,
    },
  };

  document.documentElement.classList.add('fullcourt-native');
  document.body.classList.add('fullcourt-native');
  document.body.dataset.platform = Capacitor.getPlatform();
  return true;
}
