'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { normalizeManifestUrl, maskManifestUrl } = require('./video-service.cjs');

function createVideoStore(directory) {
  const file = path.join(directory, 'video-settings.json');
  let manifestUrl = '';

  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved?.manifestUrl) {
      manifestUrl = normalizeManifestUrl(saved.manifestUrl);
    }
  } catch {
    manifestUrl = '';
  }

  function persist(nextUrl) {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ manifestUrl: nextUrl }, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  }

  return {
    getManifestUrl: () => manifestUrl,
    getSettings: () => ({
      configured: Boolean(manifestUrl),
      maskedUrl: maskManifestUrl(manifestUrl),
    }),
    save(input) {
      const nextUrl = input?.manifestUrl ? normalizeManifestUrl(input.manifestUrl) : '';
      persist(nextUrl);
      manifestUrl = nextUrl;
      return {
        configured: Boolean(manifestUrl),
        maskedUrl: maskManifestUrl(manifestUrl),
      };
    },
  };
}

module.exports = { createVideoStore };
