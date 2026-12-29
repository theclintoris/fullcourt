'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const bridge = {
  gameAlerts: {
    settings: () => ipcRenderer.invoke('alerts:settings'),
    save: (preferences) => ipcRenderer.invoke('alerts:save', preferences),
  },
  video: {
    settings: () => ipcRenderer.invoke('video:settings'),
    saveSettings: (payload) => ipcRenderer.invoke('video:save-settings', payload),
    catalog: (force) => ipcRenderer.invoke('video:catalog', { force: Boolean(force) }),
    streams: (itemId, type, force) =>
      ipcRenderer.invoke('video:streams', { itemId, type, force: Boolean(force) }),
    meta: (itemId, type, force) =>
      ipcRenderer.invoke('video:meta', { itemId, type, force: Boolean(force) }),
    openExternal: (url) => ipcRenderer.invoke('video:open-external', { url }),
  },
  scoreboard: (date) => ipcRenderer.invoke('nba:scoreboard', { date: date || null }),
  game: (gameId) => ipcRenderer.invoke('nba:game', { gameId }),
  player: (playerId, seasonYear) =>
    ipcRenderer.invoke('nba:player', { playerId, seasonYear }),
  playerGames: (playerId, seasonYear) =>
    ipcRenderer.invoke('nba:player-games', { playerId, seasonYear }),
  teamStats: (seasonYear) => ipcRenderer.invoke('nba:team-stats', { seasonYear }),
  teamPeriodStats: (seasonYear, period) =>
    ipcRenderer.invoke('nba:team-period-stats', { seasonYear, period }),
  playerStats: (seasonYear) => ipcRenderer.invoke('nba:player-stats', { seasonYear }),
  playedWinRates: (seasonYear, playerIds) =>
    ipcRenderer.invoke('nba:played-win-rates', { seasonYear, playerIds }),
  playerPeriodStats: (seasonYear, playerIds, period) =>
    ipcRenderer.invoke('nba:player-period-stats', { seasonYear, playerIds, period }),
  duoStats: (seasonYear) => ipcRenderer.invoke('nba:duo-stats', { seasonYear }),
  standings: (seasonYear) => ipcRenderer.invoke('nba:standings', { seasonYear }),
  cupStandings: () => ipcRenderer.invoke('nba:cup-standings'),
  cupKnockout: (year) => ipcRenderer.invoke('nba:cup-knockout', { year }),
  dailyLeaders: (date) => ipcRenderer.invoke('nba:daily-leaders', { date }),
  records: () => ipcRenderer.invoke('nba:records'),
  refreshRecords: () => ipcRenderer.invoke('nba:refresh-records'),
  onRecordsUpdated: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nba:records-updated', listener);
    return () => ipcRenderer.removeListener('nba:records-updated', listener);
  },
  onRecordsSyncError: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nba:records-sync-error', listener);
    return () => ipcRenderer.removeListener('nba:records-sync-error', listener);
  },
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizedChange: (callback) => {
      const listener = (_event, isMaximized) => callback(Boolean(isMaximized));
      ipcRenderer.on('window:maximized-change', listener);
      return () => ipcRenderer.removeListener('window:maximized-change', listener);
    },
  },
};

contextBridge.exposeInMainWorld('fullcourt', bridge);
