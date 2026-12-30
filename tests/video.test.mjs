import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { findMatchingVideoGame, formatStreamDetails } from '../src/lib/video-match.js';

const require = createRequire(import.meta.url);
const {
  normalizeManifestUrl,
  baseUrlFromManifest,
  extractNbaTeams,
  isNbaGameMeta,
  filterPlayableStreams,
  extractStreamMeta,
  maskManifestUrl,
} = require('../electron/video-service.cjs');

test('normalizeManifestUrl accepts https and stremio URLs and rejects unsafe schemes', () => {
  assert.equal(
    normalizeManifestUrl('https://sports.highfly.to/abc/manifest.json'),
    'https://sports.highfly.to/abc/manifest.json',
  );
  assert.equal(
    normalizeManifestUrl('stremio://sports.highfly.to/abc/'),
    'https://sports.highfly.to/abc/manifest.json',
  );
  assert.equal(
    baseUrlFromManifest('https://sports.highfly.to/abc/manifest.json?x=1'),
    'https://sports.highfly.to/abc',
  );
  assert.equal(normalizeManifestUrl(''), '');
  assert.throws(() => normalizeManifestUrl('http://sports.highfly.to/abc/manifest.json'));
  assert.throws(() => normalizeManifestUrl('javascript:alert(1)'));
});

test('maskManifestUrl hides token segment while keeping origin visible', () => {
  const masked = maskManifestUrl('https://sports.highfly.to/12345678-aaaa-bbbb-cccc-ddddeeee9999.0123456789abcdef/manifest.json');
  assert.ok(masked.startsWith('https://sports.highfly.to/1234'));
  assert.ok(masked.endsWith('/manifest.json'));
  assert.ok(!masked.includes('bbbb-cccc'));
});

test('extractNbaTeams matches two distinct NBA teams in order with ESPN logos', () => {
  const teams = extractNbaTeams('Phoenix Suns vs Golden State Warriors');
  assert.equal(teams.length, 2);
  assert.equal(teams[0].abbreviation, 'PHX');
  assert.equal(teams[0].logo, 'https://a.espncdn.com/i/teamlogos/nba/500/phx.png');
  assert.equal(teams[1].abbreviation, 'GSW');
  assert.equal(teams[1].logo, 'https://a.espncdn.com/i/teamlogos/nba/500/gs.png');

  assert.equal(extractNbaTeams('Lakers pregame show').length, 1);
  assert.equal(extractNbaTeams('(FHD) : TSN 1').length, 0);
  assert.equal(extractNbaTeams('Celtics vs Celtics scrimmage').length, 1);
});

test('isNbaGameMeta keeps only matchups with 2 NBA teams and filters out channels and other sports', () => {
  assert.equal(isNbaGameMeta({
    id: 'streamed:basketball-toronto-raptors-new-orleans-pelicans-20816',
    name: 'Toronto Raptors vs New Orleans Pelicans',
    genres: ['Basketball', 'NBA'],
    category: 'basketball',
  }), true);
  assert.equal(isNbaGameMeta({
    id: 'streamed:basketball-boston-celtics-cleveland-cavaliers-99',
    name: 'Boston Celtics vs Cleveland Cavaliers',
    category: 'basketball',
  }), true);
  assert.equal(isNbaGameMeta({
    id: 'streamed:basketball-lakers-postgame-99',
    name: 'Lakers Postgame Show',
    genres: ['Basketball', 'NBA'],
    category: 'basketball',
  }), false);
  assert.equal(isNbaGameMeta({
    id: 'leaf:us-espn-hd',
    name: 'US: ESPN HD',
    genres: ['Sports', 'NBA'],
  }), false);
  assert.equal(isNbaGameMeta({
    id: 'streamed:basketball-washington-huskies-oregon-ducks-10',
    name: 'Washington Huskies vs Oregon Ducks',
    genres: ['Basketball'],
    category: 'basketball',
  }), false);
  assert.equal(isNbaGameMeta({
    id: 'streamed:football-arsenal-chelsea-12',
    name: 'Arsenal vs Chelsea',
    genres: ['Football'],
    category: 'football',
  }), false);
});

test('filterPlayableStreams removes locked and tip entries and ranks HLS feeds by quality', () => {
  const result = filterPlayableStreams([
    {
      name: '🔒 Leaf · Lakers vs Celtics',
      title: '1080p · ~11 Mbps · Smooth 60 fps · 🔒 Upgrade to Premium',
      url: 'https://www.google.com',
    },
    {
      name: 'Leaf · Sportsnet East',
      title: '720p (HD) · ~4.4 Mbps · 30 fps · Stereo · English',
      url: 'https://cdn.example.com/live/east.m3u8?ft=abc',
    },
    {
      name: 'Leaf · NBC 4 New York',
      title: '1080p (Full HD) · ~8.4 Mbps · Smooth 60 fps · Stereo · English',
      url: 'https://cdn.example.com/live/nbc.m3u8?ft=xyz',
    },
    {
      name: 'Tip: Use an external player',
      title: 'MPV and VLC are recommended.',
      url: 'https://sports.highfly.to/health',
    },
  ]);

  assert.equal(result.hiddenLockedCount, 1);
  assert.equal(result.hiddenTipCount, 1);
  assert.equal(result.streams.length, 2);
  assert.equal(result.streams[0].label, 'NBC 4 New York');
  assert.equal(result.streams[0].quality, '1080p');
  assert.equal(result.streams[0].fps, 60);
  assert.equal(result.streams[0].bitrate, '~8.4 Mbps');
  assert.equal(result.streams[0].language, 'English');
  assert.equal(result.streams[1].quality, '720p');
});

test('extractStreamMeta handles 4K, kbps formats, and prefers title resolution over channel name', () => {
  const meta = extractStreamMeta('(4K) : Sports Feed', '4K · 50 fps · 950 kbps · Spanish');
  assert.equal(meta.quality, '4K');
  assert.equal(meta.qualityRank, 2160);
  assert.equal(meta.fps, 50);
  assert.equal(meta.bitrateKbps, 950);
  assert.equal(meta.language, 'Spanish');

  const channelMeta = extractStreamMeta('Leaf · SPORTSNET ONE 4K', '720p (HD) · ~4.4 Mbps · 30 fps · English');
  assert.equal(channelMeta.quality, '720p');
  assert.equal(channelMeta.qualityRank, 720);
});

test('findMatchingVideoGame matches unordered ESPN team IDs and abbreviations', () => {
  const catalog = [
    {
      id: 'streamed:basketball-toronto-raptors-new-orleans-pelicans-20816',
      name: 'Toronto Raptors vs New Orleans Pelicans',
      teams: [
        { espnId: '28', abbreviation: 'TOR' },
        { espnId: '3', abbreviation: 'NOP' },
      ],
    },
    {
      id: 'streamed:basketball-phoenix-suns-golden-state-warriors-20816',
      name: 'Phoenix Suns vs Golden State Warriors',
      teams: [
        { espnId: '21', abbreviation: 'PHX' },
        { espnId: '9', abbreviation: 'GSW' },
      ],
    },
  ];
  assert.equal(
    findMatchingVideoGame(catalog, { away: { id: '3', abbreviation: 'NO' }, home: { id: '28', abbreviation: 'TOR' } })?.id,
    'streamed:basketball-toronto-raptors-new-orleans-pelicans-20816',
  );
  assert.equal(
    findMatchingVideoGame(catalog, { away: { abbreviation: 'GS' }, home: { abbreviation: 'PHX' } })?.id,
    'streamed:basketball-phoenix-suns-golden-state-warriors-20816',
  );
  assert.equal(
    findMatchingVideoGame(catalog, { away: { id: '1', abbreviation: 'ATL' }, home: { id: '2', abbreviation: 'BOS' } }),
    null,
  );
  assert.equal(
    formatStreamDetails({ quality: '1080p', fps: 60, bitrate: '~6.3 Mbps', language: 'English' }),
    '1080p · 60 fps · ~6.3 Mbps · English',
  );
});

test('video player config enables web workers, disables aggressive low-latency mode, and removes blur over video', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /worker-src\s+'self'\s+blob:/);

  const playerSrc = fs.readFileSync(path.join(root, 'src', 'lib', 'video-player.js'), 'utf8');
  assert.match(playerSrc, /enableWorker:\s*true/);
  assert.match(playerSrc, /lowLatencyMode:\s*false/);
  assert.match(playerSrc, /capLevelToPlayerSize:\s*true/);
  assert.match(playerSrc, /maxBufferHole:\s*0\.6/);
  assert.match(playerSrc, /maxAudioFramesDrift:\s*4/);
  assert.match(playerSrc, /stretchShortVideoTrack:\s*true/);
  assert.match(playerSrc, /bufferStalledError/);

  const css = fs.readFileSync(path.join(root, 'src', 'styles', 'watch-live.css'), 'utf8');
  assert.doesNotMatch(css, /backdrop-filter\s*:/);
});
