'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { CATEGORIES, FRESH_MS, createRecordsService, _internal } = require('./records-core.cjs');

const service = createRecordsService();

function bundledRecordsPath() {
  return path.join(__dirname, '..', 'src', 'data', 'records.json');
}

function recordsPath(dataDir) {
  return path.join(dataDir, 'records.json');
}

function statePath(dataDir) {
  return path.join(dataDir, 'records-sync.json');
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  try {
    fs.renameSync(temporary, file);
  } catch {
    fs.rmSync(file, { force: true });
    fs.renameSync(temporary, file);
  }
}

function bundledRecords() {
  return readJson(bundledRecordsPath(), null);
}

function readState(dataDir) {
  return readJson(statePath(dataDir), {});
}

function loadSnapshot(dataDir) {
  return readJson(recordsPath(dataDir), null) || bundledRecords();
}

function storageFor(dataDir) {
  if (!dataDir) return undefined;
  return {
    readState: () => readState(dataDir),
    loadSnapshot: () => loadSnapshot(dataDir),
    hasSnapshot: () => fs.existsSync(recordsPath(dataDir)),
    writeSnapshot: (snapshot) => writeJsonAtomic(recordsPath(dataDir), snapshot),
    writeState: (state) => writeJsonAtomic(statePath(dataDir), state),
  };
}

module.exports = {
  CATEGORIES,
  FRESH_MS,
  getRecords: (dataDir) => service.getRecords(storageFor(dataDir)),
  refreshRecords: (dataDir, options) => service.refreshRecords(storageFor(dataDir), options),
  syncOnLaunch: (dataDir) => service.syncOnLaunch(storageFor(dataDir)),
  _internal,
};
