'use strict';

const duoTeams = require('./duo-teams.json');

const REQUEST_TIMEOUT_MS = 15_000;
const MANIFEST_TTL_MS = 30 * 60_000;
const CATALOG_TTL_MS = 30_000;
const STREAM_TTL_MS = 20_000;
const META_TTL_MS = 5 * 60_000;

const LOGO_TO_ABBR = {
  gs: 'GSW',
  no: 'NOP',
  ny: 'NYK',
  sa: 'SAS',
  utah: 'UTA',
  wsh: 'WAS',
};

const TEAM_EXTRA_ALIASES = {
  '5': ['cavs'],
  '6': ['mavs'],
  '12': ['la clippers'],
  '13': ['la lakers'],
  '16': ['wolves'],
  '20': ['sixers'],
  '22': ['blazers'],
};

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NBA_TEAM_MATCHERS = duoTeams.map((team) => {
  const words = team.name.split(' ');
  const mascot = team.name === 'Portland Trail Blazers' ? 'Trail Blazers' : words[words.length - 1];
  const aliases = [
    team.name,
    mascot,
    ...(TEAM_EXTRA_ALIASES[team.espnId] || []),
  ];
  // Match longest alias first so "Los Angeles Lakers" matches before "Lakers".
  aliases.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`\\b(?:${aliases.map(escapeRegex).join('|')})\\b`, 'gi');
  const abbr = LOGO_TO_ABBR[team.logoCode] || team.logoCode.toUpperCase();
  return {
    espnId: team.espnId,
    name: team.name,
    shortDisplayName: mascot,
    abbreviation: abbr,
    logoCode: team.logoCode,
    logo: `https://a.espncdn.com/i/teamlogos/nba/500/${team.logoCode}.png`,
    pattern,
  };
});

const LOCKED_TEXT_RE = /upgrade to (?:premium|watch)|^tip:|external player|mpv and vlc|\uD83D\uDD12/i;
const PLAYABLE_URL_RE = /\.(?:m3u8|mp4|webm)(?:$|[?#])/i;
const HLS_URL_RE = /\.m3u8(?:$|[?#])/i;

const cache = new Map();

function cacheGet(key, ttl) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt >= ttl) return null;
  return entry;
}

function cacheSet(key, data) {
  const storedAt = Date.now();
  cache.set(key, { data, storedAt });
  if (cache.size > 60) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].storedAt - b[1].storedAt)[0];
    if (oldest) cache.delete(oldest[0]);
  }
  return { data, fetchedAt: storedAt };
}

function normalizeManifestUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) return '';
  if (/^stremio:\/\//i.test(raw)) {
    raw = raw.replace(/^stremio:\/\//i, 'https://');
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Enter a valid https:// Stremio manifest URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// manifest URLs are supported.');
  }
  parsed.hash = '';
  parsed.search = '';
  if (!parsed.pathname.endsWith('/manifest.json')) {
    parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}/manifest.json`;
  }
  return parsed.toString();
}

function baseUrlFromManifest(manifestUrl) {
  const normalized = normalizeManifestUrl(manifestUrl);
  if (!normalized) return '';
  return normalized.replace(/\/manifest\.json$/i, '');
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      const error = new Error(
        response.status === 404
          ? 'The stream addon endpoint was not found.'
          : response.status === 401 || response.status === 403
            ? 'The stream addon rejected this manifest URL.'
            : `The stream addon returned an error (${response.status}).`,
      );
      error.code = `HTTP_${response.status}`;
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      const timeoutError = new Error('The stream addon took too long to respond.');
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function extractNbaTeams(text) {
  const input = String(text || '');
  if (!input) return [];
  const found = [];
  for (const matcher of NBA_TEAM_MATCHERS) {
    matcher.pattern.lastIndex = 0;
    const match = matcher.pattern.exec(input);
    if (!match) continue;
    found.push({
      index: match.index,
      team: {
        id: matcher.espnId,
        espnId: matcher.espnId,
        name: matcher.name,
        displayName: matcher.name,
        shortDisplayName: matcher.shortDisplayName,
        abbreviation: matcher.abbreviation,
        logoCode: matcher.logoCode,
        logo: matcher.logo,
      },
    });
  }
  found.sort((a, b) => a.index - b.index);
  return found.map((entry) => entry.team);
}

function isNbaGameMeta(item) {
  if (!item || typeof item !== 'object') return false;
  const id = String(item.id || '');
  // Exclude 24/7 IPTV channels (leaf:*) — keep 2-team NBA matchups only.
  if (id.startsWith('leaf:')) return false;
  if (id.startsWith('streamed:') && !id.startsWith('streamed:basketball-')) return false;

  const category = String(item.category || '').trim().toLowerCase();
  if (category && category !== 'basketball' && category !== 'nba' && category !== 'sports') {
    return false;
  }

  return extractNbaTeams(item.name).length === 2;
}

function extractStreamMeta(name, title) {
  const titleRes = /\b(2160p|4k|1440p|1080p|720p|540p|480p|360p)\b/i.exec(title || '');
  const resMatch = titleRes || /\b(2160p|4k|1440p|1080p|720p|540p|480p|360p)\b/i.exec(name || '');
  const combined = `${title || ''} ${name || ''}`;
  const fpsMatch = /(\d{2,3})\s*fps/i.exec(combined);
  const bitrateMatch = /(~?\d+(?:\.\d+)?\s*(?:Mbps|kbps))/i.exec(combined);
  const langMatch = /\b(English|Spanish|French|German|Italian|Portuguese|Russian|Arabic|Turkish|Greek)\b/i.exec(title || '');

  const quality = resMatch ? (resMatch[1].toLowerCase() === '4k' ? '2160p' : resMatch[1].toLowerCase()) : '';
  const qualityRank = quality ? Number.parseInt(quality, 10) || 0 : 0;
  const fps = fpsMatch ? Number.parseInt(fpsMatch[1], 10) : null;
  const bitrateNum = bitrateMatch ? Number.parseFloat(bitrateMatch[1].replace(/[^\d.]/g, '')) || 0 : 0;
  const bitrateKbps = bitrateMatch && /kbps/i.test(bitrateMatch[1]) ? bitrateNum : bitrateNum * 1000;

  return {
    quality: quality === '2160p' ? '4K' : quality,
    qualityRank,
    fps,
    bitrate: bitrateMatch ? bitrateMatch[1].trim() : '',
    bitrateKbps,
    language: langMatch ? langMatch[1] : '',
  };
}

function isBlockedStreamUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const host = parsed.hostname.toLowerCase();
    if (host === 'google.com' || host === 'www.google.com') return true;
    if (/\/health\/?$/i.test(parsed.pathname)) return true;
    return false;
  } catch {
    return true;
  }
}

function filterPlayableStreams(rawStreams = []) {
  const streams = [];
  let hiddenLockedCount = 0;
  let hiddenTipCount = 0;

  for (const entry of Array.isArray(rawStreams) ? rawStreams : []) {
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name || entry.title || 'Live feed').trim();
    const title = String(entry.title || entry.description || '').trim();
    const url = String(entry.url || '').trim();

    if (/^tip:|external player|mpv and vlc/i.test(`${name} ${title}`) || /\/health\/?$/i.test(url)) {
      hiddenTipCount += 1;
      continue;
    }
    if (LOCKED_TEXT_RE.test(name) || LOCKED_TEXT_RE.test(title) || !url || isBlockedStreamUrl(url)) {
      hiddenLockedCount += 1;
      continue;
    }
    const isHls = HLS_URL_RE.test(url);
    const isDirect = isHls || PLAYABLE_URL_RE.test(url);
    if (!isDirect) {
      hiddenLockedCount += 1;
      continue;
    }

    const parsedMeta = extractStreamMeta(name, title);
    const parts = name.split('·').map((part) => part.trim()).filter(Boolean);
    const label = parts.length > 1 ? parts.slice(1).join(' · ') : name;

    streams.push({
      id: `${streams.length}:${label}`,
      name,
      label,
      provider: parts.length > 1 ? parts[0] : '',
      title,
      url,
      isHls,
      quality: parsedMeta.quality,
      qualityRank: parsedMeta.qualityRank,
      fps: parsedMeta.fps,
      bitrate: parsedMeta.bitrate,
      bitrateKbps: parsedMeta.bitrateKbps,
      language: parsedMeta.language,
      notWebReady: Boolean(entry.behaviorHints?.notWebReady),
    });
  }

  streams.sort((a, b) =>
    Number(b.isHls) - Number(a.isHls) ||
    b.qualityRank - a.qualityRank ||
    (b.fps || 0) - (a.fps || 0) ||
    b.bitrateKbps - a.bitrateKbps,
  );

  return { streams, hiddenLockedCount, hiddenTipCount };
}

function pickSportCatalog(manifest) {
  const catalogs = Array.isArray(manifest?.catalogs) ? manifest.catalogs : [];
  const sport = catalogs.find((entry) => entry?.type === 'sport' && entry?.id);
  if (sport) return { type: sport.type, id: sport.id, name: sport.name || 'Live Now' };
  if (catalogs[0]?.type && catalogs[0]?.id) {
    return { type: catalogs[0].type, id: catalogs[0].id, name: catalogs[0].name || 'Live' };
  }
  return { type: 'sport', id: 'sports_live', name: 'Live Now' };
}

async function getManifest(manifestUrl, { force = false } = {}) {
  const normalized = normalizeManifestUrl(manifestUrl);
  if (!normalized) {
    const error = new Error('No stream manifest URL is configured.');
    error.code = 'NOT_CONFIGURED';
    throw error;
  }
  const key = `video:manifest:${normalized}`;
  if (!force) {
    const cached = cacheGet(key, MANIFEST_TTL_MS);
    if (cached) return cached;
  }
  const manifest = await fetchJson(normalized);
  return cacheSet(key, manifest);
}

async function getVideoCatalog(manifestUrl, { force = false } = {}) {
  const normalized = normalizeManifestUrl(manifestUrl);
  if (!normalized) {
    return {
      data: {
        configured: false,
        addonName: '',
        addonVersion: '',
        catalogName: '',
        type: 'sport',
        games: [],
        totalCatalogCount: 0,
        filteredOutCount: 0,
      },
      fetchedAt: Date.now(),
      stale: false,
    };
  }
  const baseUrl = baseUrlFromManifest(normalized);
  const key = `video:catalog:${normalized}`;
  if (!force) {
    const cached = cacheGet(key, CATALOG_TTL_MS);
    if (cached) return { ...cached, stale: false };
  }
  const manifestResult = await getManifest(normalized, { force });
  const manifest = manifestResult.data;
  const catalog = pickSportCatalog(manifest);
  const catalogJson = await fetchJson(`${baseUrl}/catalog/${encodeURIComponent(catalog.type)}/${encodeURIComponent(catalog.id)}.json`);
  const allMetas = Array.isArray(catalogJson?.metas) ? catalogJson.metas : [];
  const games = allMetas.filter(isNbaGameMeta).map((item) => ({
    id: String(item.id),
    type: String(item.type || catalog.type),
    name: String(item.name || 'NBA Game').trim(),
    teams: extractNbaTeams(item.name),
    poster: typeof item.poster === 'string' && /^https:\/\//i.test(item.poster) ? item.poster : '',
    background: typeof item.background === 'string' && /^https:\/\//i.test(item.background) ? item.background : '',
    genres: Array.isArray(item.genres) ? item.genres : [],
    description: String(item.description || '').trim(),
    releaseInfo: String(item.releaseInfo || '').trim(),
    isLive: /live/i.test(`${item.releaseInfo || ''} ${item.description || ''}`),
  }));

  const stored = cacheSet(key, {
    configured: true,
    addonName: String(manifest?.name || 'Sports Streams'),
    addonVersion: String(manifest?.version || ''),
    catalogName: catalog.name,
    type: catalog.type,
    games,
    totalCatalogCount: allMetas.length,
    filteredOutCount: Math.max(0, allMetas.length - games.length),
  });
  return { ...stored, stale: false };
}

async function getVideoStreams(manifestUrl, itemId, type = 'sport', { force = false } = {}) {
  const normalized = normalizeManifestUrl(manifestUrl);
  if (!normalized) {
    const error = new Error('No stream manifest URL is configured.');
    error.code = 'NOT_CONFIGURED';
    throw error;
  }
  const safeId = String(itemId || '').trim();
  const safeType = String(type || 'sport').trim() || 'sport';
  if (!safeId) {
    throw new Error('Missing game ID for stream lookup.');
  }
  const baseUrl = baseUrlFromManifest(normalized);
  const key = `video:streams:${normalized}:${safeType}:${safeId}`;
  if (!force) {
    const cached = cacheGet(key, STREAM_TTL_MS);
    if (cached) return { ...cached, stale: false };
  }
  const streamJson = await fetchJson(
    `${baseUrl}/stream/${encodeURIComponent(safeType)}/${encodeURIComponent(safeId)}.json`,
  );
  const filtered = filterPlayableStreams(streamJson?.streams);
  const stored = cacheSet(key, {
    itemId: safeId,
    type: safeType,
    ...filtered,
  });
  return { ...stored, stale: false };
}

async function getVideoMeta(manifestUrl, itemId, type = 'sport', { force = false } = {}) {
  const normalized = normalizeManifestUrl(manifestUrl);
  if (!normalized || !itemId) return { data: null, fetchedAt: Date.now(), stale: false };
  const baseUrl = baseUrlFromManifest(normalized);
  const key = `video:meta:${normalized}:${type}:${itemId}`;
  if (!force) {
    const cached = cacheGet(key, META_TTL_MS);
    if (cached) return { ...cached, stale: false };
  }
  const metaJson = await fetchJson(
    `${baseUrl}/meta/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}.json`,
  );
  const stored = cacheSet(key, metaJson?.meta || null);
  return { ...stored, stale: false };
}

function maskManifestUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const token = segments[0];
      const masked = token.length > 8 ? `${token.slice(0, 4)}…${token.slice(-4)}` : '••••';
      return `${parsed.origin}/${masked}/${segments.slice(1).join('/')}`;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '';
  }
}

module.exports = {
  normalizeManifestUrl,
  baseUrlFromManifest,
  extractNbaTeams,
  isNbaGameMeta,
  filterPlayableStreams,
  extractStreamMeta,
  maskManifestUrl,
  getManifest,
  getVideoCatalog,
  getVideoStreams,
  getVideoMeta,
};
