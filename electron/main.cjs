'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, Notification, shell, session } = require('electron');
const { createGameAlerts } = require('./game-alerts.cjs');
const { createVideoStore } = require('./video-store.cjs');
const {
  getVideoCatalog,
  getVideoStreams,
  getVideoMeta,
} = require('./video-service.cjs');
const {
  ServiceError,
  getScoreboard,
  getGame,
  getPlayer,
  getPlayerGames,
} = require('./nba-service.cjs');
const {
  getTeamStats,
  getTeamPeriodStats,
  getPlayerStats,
  getPlayedWinRates,
  getPlayerPeriodStats,
  getDuoStats,
  getStandings,
  getCupStandings,
  getCupKnockout,
  getDailyLeaders,
} = require('./league-service.cjs');
const recordsService = require('./records-service.cjs');

const APP_ID = 'com.fullcourt.nba';
const isDevelopment = !app.isPackaged;

let mainWindow = null;
let recordsSyncStarted = false;
let gameAlerts;
let videoStore;

app.setAppUserModelId(APP_ID);

function getIconPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icon.ico');
  }
  return path.join(__dirname, '..', 'build', 'icon.png');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#0c1017',
    title: 'FullCourt',
    icon: getIconPath(),
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isDevelopment && process.env.FULLCOURT_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });

  const sendWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window:maximized-change', mainWindow.isMaximized());
  };

  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('enter-full-screen', sendWindowState);
  mainWindow.on('leave-full-screen', sendWindowState);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const currentUrl = mainWindow?.webContents.getURL() || '';
    if (url !== currentUrl) event.preventDefault();
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const modifier = input.control || input.meta;
    if (modifier && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (modifier && (input.key === '+' || input.key === '-')) {
      event.preventDefault();
    } else if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  return mainWindow;
}

function assertTrustedSender(event) {
  const url = event.senderFrame?.url || '';
  if (!url.startsWith('file://') && !/^https?:\/\/(localhost|127\.0\.0\.1):\d+\//.test(url)) {
    throw new ServiceError('Request blocked.', 'UNTRUSTED_SENDER', 403);
  }
}

function toErrorPayload(error) {
  const isKnown = error instanceof ServiceError;
  return {
    ok: false,
    error: {
      code: isKnown ? error.code : 'UNEXPECTED',
      message: isKnown ? error.message : 'Something went wrong while loading NBA data.',
    },
  };
}

async function respond(loader) {
  try {
    const result = await loader();
    return {
      ok: true,
      data: result.data,
      meta: {
        fetchedAt: result.fetchedAt,
        stale: Boolean(result.stale),
        warning: result.warning || null,
      },
    };
  } catch (error) {
    console.error('[FullCourt]', error);
    return toErrorPayload(error);
  }
}

function recordsPayload(result) {
  return {
    ok: true,
    data: result.data,
    meta: {
      fetchedAt: result.fetchedAt || null,
      stale: Boolean(result.stale),
      warning: result.warning || null,
      refreshing: Boolean(result.refreshing),
      lastAttempt: result.lastAttempt || null,
    },
  };
}

function broadcastRecords(payload, channel = 'nba:records-updated') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function startRecordsSync() {
  if (recordsSyncStarted) return;
  recordsSyncStarted = true;
  if (process.env.FULLCOURT_SKIP_RECORDS_SYNC === '1') return;

  recordsService
    .syncOnLaunch(app.getPath('userData'))
    .then((result) => broadcastRecords(recordsPayload(result)))
    .catch((error) => {
      console.error('[FullCourt] Records sync failed:', error);
      broadcastRecords(toErrorPayload(error), 'nba:records-sync-error');
    });
}

ipcMain.handle('nba:scoreboard', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getScoreboard(payload.date));
});

ipcMain.handle('nba:game', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getGame(payload.gameId));
});

ipcMain.handle('nba:player', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getPlayer(payload.playerId, payload.seasonYear));
});

ipcMain.handle('nba:player-games', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getPlayerGames(payload.playerId, payload.seasonYear));
});

ipcMain.handle('nba:team-stats', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getTeamStats(payload.seasonYear));
});

ipcMain.handle('nba:team-period-stats', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getTeamPeriodStats(payload.seasonYear, payload.period));
});

ipcMain.handle('nba:player-stats', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getPlayerStats(payload.seasonYear));
});

ipcMain.handle('nba:played-win-rates', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getPlayedWinRates(payload.seasonYear, payload.playerIds));
});

ipcMain.handle('nba:player-period-stats', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getPlayerPeriodStats(payload.seasonYear, payload.playerIds, payload.period));
});

ipcMain.handle('nba:duo-stats', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getDuoStats(payload.seasonYear));
});

ipcMain.handle('nba:standings', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getStandings(payload.seasonYear));
});

ipcMain.handle('nba:cup-standings', async (event) => {
  assertTrustedSender(event);
  return respond(getCupStandings);
});

ipcMain.handle('nba:cup-knockout', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getCupKnockout(payload.year));
});

ipcMain.handle('nba:daily-leaders', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getDailyLeaders(payload.date));
});

ipcMain.handle('nba:records', async (event) => {
  assertTrustedSender(event);
  try {
    return recordsPayload(recordsService.getRecords(app.getPath('userData')));
  } catch (error) {
    console.error('[FullCourt] Records load failed:', error);
    return toErrorPayload(error);
  }
});

ipcMain.handle('nba:refresh-records', async (event) => {
  assertTrustedSender(event);
  try {
    const result = await recordsService.refreshRecords(app.getPath('userData'), { force: true });
    const payload = recordsPayload(result);
    broadcastRecords(payload);
    return payload;
  } catch (error) {
    console.error('[FullCourt] Records refresh failed:', error);
    const payload = toErrorPayload(error);
    broadcastRecords(payload, 'nba:records-sync-error');
    return payload;
  }
});

ipcMain.handle('window:minimize', (event) => {
  assertTrustedSender(event);
  BrowserWindow.fromWebContents(event.sender)?.minimize();
});

ipcMain.handle('alerts:settings', (event) => {
  assertTrustedSender(event);
  return { ...gameAlerts.get(), allowed: Notification.isSupported() };
});

ipcMain.handle('alerts:save', (event, preferences) => {
  assertTrustedSender(event);
  return { ...gameAlerts.save(preferences), allowed: Notification.isSupported() };
});

ipcMain.handle('video:settings', (event) => {
  assertTrustedSender(event);
  return { ok: true, data: videoStore.getSettings(), meta: null };
});

ipcMain.handle('video:save-settings', (event, payload = {}) => {
  assertTrustedSender(event);
  try {
    return { ok: true, data: videoStore.save(payload), meta: null };
  } catch (error) {
    return {
      ok: false,
      error: { code: 'INVALID_MANIFEST', message: error.message || 'Invalid manifest URL.' },
    };
  }
});

ipcMain.handle('video:catalog', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() => getVideoCatalog(videoStore.getManifestUrl(), { force: Boolean(payload.force) }));
});

ipcMain.handle('video:streams', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() =>
    getVideoStreams(videoStore.getManifestUrl(), payload.itemId, payload.type, {
      force: Boolean(payload.force),
    }),
  );
});

ipcMain.handle('video:meta', async (event, payload = {}) => {
  assertTrustedSender(event);
  return respond(() =>
    getVideoMeta(videoStore.getManifestUrl(), payload.itemId, payload.type, {
      force: Boolean(payload.force),
    }),
  );
});

ipcMain.handle('video:open-external', async (event, payload = {}) => {
  assertTrustedSender(event);
  const url = String(payload.url || '').trim();
  if (!/^https:\/\//i.test(url)) {
    return { ok: false, error: { code: 'INVALID_URL', message: 'Only https:// stream links can be opened externally.' } };
  }
  await shell.openExternal(url);
  return { ok: true, data: { opened: true }, meta: null };
});

ipcMain.handle('window:toggle-maximize', (event) => {
  assertTrustedSender(event);
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window) return false;
  if (window.isMaximized()) window.unmaximize();
  else window.maximize();
  return window.isMaximized();
});

ipcMain.handle('window:close', (event) => {
  assertTrustedSender(event);
  BrowserWindow.fromWebContents(event.sender)?.close();
});

ipcMain.handle('window:is-maximized', (event) => {
  assertTrustedSender(event);
  return BrowserWindow.fromWebContents(event.sender)?.isMaximized() || false;
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'fullscreen');
    });

    gameAlerts = createGameAlerts(app.getPath('userData'), ({ title, body, key }) => {
      if (!Notification.isSupported()) return;
      const alert = new Notification({ id: key, title: `FullCourt · ${title}`, body, icon: getIconPath() });
      alert.on('click', () => {
        if (mainWindow?.isMinimized()) mainWindow.restore();
        mainWindow?.focus();
      });
      alert.show();
    });
    videoStore = createVideoStore(app.getPath('userData'));
    createWindow();
    void gameAlerts.start();
    if (mainWindow) {
      mainWindow.webContents.once('did-finish-load', () => {
        setTimeout(startRecordsSync, 1200);
      });
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
  app.on('before-quit', () => gameAlerts?.stop());
}
