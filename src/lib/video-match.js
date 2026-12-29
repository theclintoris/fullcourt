const ABBR_ALIASES = {
  GS: 'GSW',
  NO: 'NOP',
  NY: 'NYK',
  SA: 'SAS',
  UTAH: 'UTA',
  WSH: 'WAS',
  PHO: 'PHX',
  BRK: 'BKN',
  CHO: 'CHA',
};

export function normalizeMatchAbbr(value) {
  const code = String(value || '').trim().toUpperCase();
  return ABBR_ALIASES[code] || code;
}

export function findMatchingVideoGame(catalogGames = [], nbaGame) {
  if (!Array.isArray(catalogGames) || !catalogGames.length || !nbaGame) return null;
  const awayId = nbaGame.away?.id != null ? String(nbaGame.away.id) : '';
  const homeId = nbaGame.home?.id != null ? String(nbaGame.home.id) : '';
  const awayAbbr = normalizeMatchAbbr(nbaGame.away?.abbreviation);
  const homeAbbr = normalizeMatchAbbr(nbaGame.home?.abbreviation);

  if (awayId && homeId) {
    const byId = catalogGames.find((entry) => {
      const teams = Array.isArray(entry?.teams) ? entry.teams : [];
      if (teams.length !== 2) return false;
      const ids = teams.map((t) => String(t.espnId ?? t.id ?? ''));
      return ids.includes(awayId) && ids.includes(homeId);
    });
    if (byId) return byId;
  }

  if (awayAbbr && homeAbbr) {
    const byAbbr = catalogGames.find((entry) => {
      const teams = Array.isArray(entry?.teams) ? entry.teams : [];
      if (teams.length !== 2) return false;
      const abbrs = teams.map((t) => normalizeMatchAbbr(t.abbreviation));
      return abbrs.includes(awayAbbr) && abbrs.includes(homeAbbr);
    });
    if (byAbbr) return byAbbr;
  }

  return null;
}

export function findMatchingNbaGame(scoreboardGames = [], videoGame) {
  if (!Array.isArray(scoreboardGames) || !scoreboardGames.length || !videoGame) return null;
  const videoTeams = Array.isArray(videoGame.teams) ? videoGame.teams : [];
  if (videoTeams.length !== 2) return null;

  const targetIds = videoTeams.map((t) => String(t.espnId ?? t.id ?? '')).filter(Boolean);
  if (targetIds.length === 2) {
    const byId = scoreboardGames.find((entry) => {
      const awayId = entry?.away?.id != null ? String(entry.away.id) : '';
      const homeId = entry?.home?.id != null ? String(entry.home.id) : '';
      return awayId && homeId && targetIds.includes(awayId) && targetIds.includes(homeId);
    });
    if (byId) return byId;
  }

  const targetAbbrs = videoTeams.map((t) => normalizeMatchAbbr(t.abbreviation)).filter(Boolean);
  if (targetAbbrs.length === 2) {
    const byAbbr = scoreboardGames.find((entry) => {
      const awayAbbr = normalizeMatchAbbr(entry?.away?.abbreviation);
      const homeAbbr = normalizeMatchAbbr(entry?.home?.abbreviation);
      return awayAbbr && homeAbbr && targetAbbrs.includes(awayAbbr) && targetAbbrs.includes(homeAbbr);
    });
    if (byAbbr) return byAbbr;
  }

  return null;
}

export function formatStreamDetails(stream) {
  if (!stream) return 'Live HLS feed';
  const parts = [];
  if (stream.quality) parts.push(stream.quality);
  if (stream.fps) parts.push(`${stream.fps} fps`);
  if (stream.bitrate) parts.push(stream.bitrate);
  if (stream.language) parts.push(stream.language);
  return parts.join(' · ') || 'Live HLS feed';
}
