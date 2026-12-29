'use strict';

const cheerio = require('cheerio');

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function round(value, places = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function parseNum(value) {
  const parsed = Number.parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Parses ESPN's team stats HTML page to extract exact player-level GP, GS, OR, DR
 * keyed by ESPN athlete ID.
 */
function parseEspnTeamReboundSplits(html) {
  const $ = cheerio.load(html || '');
  const identities = [];
  $('table').eq(0).find('tbody tr').each((_index, row) => {
    const anchor = $(row).find('a').first();
    const href = anchor.attr('href') || '';
    const match = href.match(/\/id\/(\d+)/);
    identities.push({
      id: match ? match[1] : '',
      name: anchor.text().trim(),
    });
  });

  const rows = [];
  $('table').eq(1).find('tbody tr').each((index, row) => {
    const ident = identities[index];
    if (!ident || !ident.id) return;
    const cells = $(row).find('td').map((_i, cell) => $(cell).text().trim()).get();
    const gp = parseNum(cells[0]);
    const gs = parseNum(cells[1]);
    const oreb = parseNum(cells[4]);
    const dreb = parseNum(cells[5]);
    const reb = parseNum(cells[6]);
    if (gp === null || gp <= 0) return;
    rows.push({ id: ident.id, name: ident.name, gp, gs, oreb, dreb, reb });
  });
  return rows;
}

/**
 * Merges multiple team split rows for traded players using GP-weighted OR/DR averages
 * and summed games started.
 */
function mergeReboundSplits(allTeamRows = []) {
  const acc = new Map();
  for (const row of allTeamRows) {
    if (!row?.id || !row.gp) continue;
    const existing = acc.get(row.id);
    if (!existing) {
      acc.set(row.id, {
        gp: row.gp,
        gs: row.gs ?? 0,
        orebTot: (row.oreb ?? 0) * row.gp,
        drebTot: (row.dreb ?? 0) * row.gp,
        hasOr: row.oreb !== null && row.oreb !== undefined,
        hasDr: row.dreb !== null && row.dreb !== undefined,
        hasGs: row.gs !== null && row.gs !== undefined,
      });
    } else {
      existing.gp += row.gp;
      existing.gs += row.gs ?? 0;
      existing.orebTot += (row.oreb ?? 0) * row.gp;
      existing.drebTot += (row.dreb ?? 0) * row.gp;
      existing.hasOr = existing.hasOr && row.oreb !== null && row.oreb !== undefined;
      existing.hasDr = existing.hasDr && row.dreb !== null && row.dreb !== undefined;
      existing.hasGs = existing.hasGs || (row.gs !== null && row.gs !== undefined);
    }
  }

  const map = new Map();
  for (const [id, entry] of acc) {
    map.set(id, {
      gamesStarted: entry.hasGs ? Math.round(entry.gs) : null,
      oreb: entry.hasOr ? round(entry.orebTot / entry.gp, 1) : null,
      dreb: entry.hasDr ? round(entry.drebTot / entry.gp, 1) : null,
    });
  }
  return map;
}

/**
 * Computes Hollinger PER, Dean Oliver Win Shares (OWS, DWS, WS, WS/48),
 * Daniel Myers BPM 2.0, and VORP from season player, team, and opponent totals.
 */
function computeAdvancedLeagueStats(players, teamTotalsByAbbr, era = {}) {
  const teams = [...teamTotalsByAbbr.values()].filter((team) => team && team.gp > 0);
  if (!players.length || !teams.length) return players;

  let lgG = 0;
  let lgPts = 0;
  let lgFgm = 0;
  let lgFga = 0;
  let lgFtm = 0;
  let lgFta = 0;
  let lgOreb = 0;
  let lgReb = 0;
  let lgAst = 0;
  let lgTov = 0;
  let lgPf = 0;
  let lgPoss = 0;

  for (const team of teams) {
    lgG += team.gp;
    lgPts += team.pts || 0;
    lgFgm += team.fgm || 0;
    lgFga += team.fga || 0;
    lgFtm += team.ftm || 0;
    lgFta += team.fta || 0;
    lgOreb += team.oreb || 0;
    lgReb += team.reb || 0;
    lgAst += team.ast || 0;
    lgTov += team.tov || 0;
    lgPf += team.pf || 0;
    lgPoss += (team.pace || era.pace || 100) * team.gp;
  }

  if (lgFgm <= 0 || lgFtm <= 0 || lgReb <= 0 || lgPf <= 0 || lgPoss <= 0 || lgG <= 0) {
    return players;
  }

  const factor = (2 / 3) - (0.5 * (lgAst / lgFgm)) / (2 * (lgFgm / lgFtm));
  const vopDenom = lgFga - lgOreb + lgTov + 0.44 * lgFta;
  const vop = vopDenom > 0 ? lgPts / vopDenom : 1;
  const drbPct = (lgReb - lgOreb) / lgReb;
  const lgPPP = lgPts / lgPoss;
  const lgPPG = lgPts / lgG;
  const lgPace = lgPoss / lgG;

  // Compute Hollinger unadjusted pace-adjusted PER across all players with minutes.
  const paceAdjUper = new Map();
  let sumWeightedUper = 0;
  let sumMinutes = 0;

  for (const player of players) {
    const team = teamTotalsByAbbr.get(player.team);
    if (!team || !(player.games > 0) || !(player.mpg > 0)) continue;
    const s = player.stats || {};
    const mp = player.mpg * player.games;
    const tmAstFg = (team.ast || 0) / Math.max(team.fgm || 1, 1);
    const oreb = s.oreb !== null && s.oreb !== undefined ? s.oreb : (s.reb || 0) * 0.27;
    const dreb = s.dreb !== null && s.dreb !== undefined ? s.dreb : Math.max((s.reb || 0) - oreb, 0);

    const uper = (1 / player.mpg) * (
      (s.tpm || 0)
      + (2 / 3) * (s.ast || 0)
      + (2 - factor * tmAstFg) * (s.fgm || 0)
      + (s.ftm || 0) * 0.5 * (1 + (1 - tmAstFg) + (2 / 3) * tmAstFg)
      - vop * (s.tov || 0)
      - vop * drbPct * ((s.fga || 0) - (s.fgm || 0))
      - vop * 0.44 * (0.44 + 0.56 * drbPct) * ((s.fta || 0) - (s.ftm || 0))
      + vop * (1 - drbPct) * dreb
      + vop * drbPct * oreb
      + vop * (s.stl || 0)
      + vop * drbPct * (s.blk || 0)
      - (s.pf || 0) * ((lgFtm / lgPf) - 0.44 * (lgFta / lgPf) * vop)
    );
    const tmPace = team.pace || lgPace;
    const adjusted = uper * (lgPace / tmPace);
    if (Number.isFinite(adjusted)) {
      paceAdjUper.set(player.id, adjusted);
      sumWeightedUper += adjusted * mp;
      sumMinutes += mp;
    }
  }

  const lgAPer = sumMinutes > 0 ? sumWeightedUper / sumMinutes : 0;

  // Group players by team for BPM 2.0 team adjustment and Win Shares.
  const byTeam = new Map();
  for (const player of players) {
    if (!byTeam.has(player.team)) byTeam.set(player.team, []);
    byTeam.get(player.team).push(player);
  }

  const computedById = new Map();

  for (const [abbr, roster] of byTeam) {
    const team = teamTotalsByAbbr.get(abbr);
    if (!team) continue;

    const g = team.gp;
    const tmMP = g * 240;
    const tmPace = team.pace || lgPace;
    const tmPoss = tmPace * g;
    const tmPts = team.pts || 0;
    const tmFgm = team.fgm || 0;
    const tmFga = team.fga || 0;
    const tmTpm = team.tpm || 0;
    const tmFtm = team.ftm || 0;
    const tmFta = team.fta || 0;
    const tmOreb = team.oreb || 0;
    const tmDreb = team.dreb || 0;
    const tmReb = team.reb || 0;
    const tmAst = team.ast || 0;
    const tmStl = team.stl || 0;
    const tmBlk = team.blk || 0;
    const tmTov = team.tov || 0;
    const tmPf = team.pf || 0;

    const oppPts = team.oppPts ?? tmPts;
    const oppFgm = team.oppFgm ?? tmFgm;
    const oppFga = team.oppFga ?? tmFga;
    const oppFtm = team.oppFtm ?? tmFtm;
    const oppFta = team.oppFta ?? tmFta;
    const oppOreb = team.oppOreb ?? tmOreb;
    const oppDreb = team.oppDreb ?? tmDreb;
    const oppTov = team.oppTov ?? tmTov;

    const mppw = Math.max(0.32 * lgPPG * (tmPace / lgPace), 0.1);
    const tmOrPct = tmOreb / Math.max(tmOreb + oppDreb, 1);
    const tmFtRatio = tmFta > 0 ? tmFtm / tmFta : 0;
    const tmScPossAll = tmFgm + (1 - ((1 - tmFtRatio) ** 2)) * 0.4 * tmFta;
    const tmPlayPct = tmScPossAll / Math.max(tmFga + 0.4 * tmFta + tmTov, 1);
    const tmOrWeight = ((1 - tmOrPct) * tmPlayPct) /
      Math.max((1 - tmOrPct) * tmPlayPct + tmOrPct * (1 - tmPlayPct), 0.001);

    const oppFtRatio = oppFta > 0 ? oppFtm / oppFta : 0;
    const oppScPossAll = oppFgm + (1 - ((1 - oppFtRatio) ** 2)) * 0.4 * oppFta;
    const dorPct = oppOreb / Math.max(oppOreb + tmDreb, 1);
    const dfgPct = oppFgm / Math.max(oppFga, 1);
    const fmWt = (dfgPct * (1 - dorPct)) /
      Math.max(dfgPct * (1 - dorPct) + (1 - dfgPct) * dorPct, 0.001);
    const tmDrtg = tmPoss > 0 ? (100 * oppPts) / tmPoss : 112;
    const tmNetRtg = tmPoss > 0 ? (100 * (tmPts - oppPts)) / tmPoss : 0;

    // Step 1: BPM 2.0 position & offensive role estimates.
    const threshEff = tmPts / Math.max(tmFga + 0.44 * tmFta, 1);
    let tmThPts = 0;
    const eligible = roster.filter((p) => p.games > 0 && p.mpg > 0);
    for (const p of eligible) {
      const s = p.stats || {};
      const tsa = ((s.fga || 0) + 0.44 * (s.fta || 0)) * p.games;
      tmThPts += Math.max(0, (s.pts || 0) * p.games - (threshEff - 0.33) * tsa);
    }

    const bpmRows = [];
    let totalWeightedMp = 0;
    let posSum = 0;
    let roleSum = 0;

    for (const p of eligible) {
      const s = p.stats || {};
      const mp = p.mpg * p.games;
      const frac = mp / Math.max(tmMP, 1);
      const trbShare = ((s.reb || 0) * p.games) / Math.max(tmReb * frac * 5, 0.001);
      const stlShare = ((s.stl || 0) * p.games) / Math.max(tmStl * frac * 5, 0.001);
      const pfShare = ((s.pf || 0) * p.games) / Math.max(tmPf * frac * 5, 0.001);
      const astShare = ((s.ast || 0) * p.games) / Math.max(tmAst * frac * 5, 0.001);
      const blkShare = ((s.blk || 0) * p.games) / Math.max(tmBlk * frac * 5, 0.001);
      const tsa = ((s.fga || 0) + 0.44 * (s.fta || 0)) * p.games;
      const thPt = Math.max(0, (s.pts || 0) * p.games - (threshEff - 0.33) * tsa);
      const thPtShare = thPt / Math.max(tmThPts * frac * 5, 0.001);

      const pos = clamp(
        2.130 + 8.668 * trbShare - 2.486 * stlShare + 0.992 * pfShare - 3.536 * astShare + 1.667 * blkShare,
        1,
        5,
      );
      const role = clamp(6.00 - 6.642 * astShare - 8.544 * thPtShare, 1, 5);
      posSum += pos * mp;
      roleSum += role * mp;
      totalWeightedMp += mp;
      bpmRows.push({ p, mp, pos, role, rawBpm: 0 });
    }

    const posAvg = totalWeightedMp > 0 ? posSum / totalWeightedMp : 3;
    const roleAvg = totalWeightedMp > 0 ? roleSum / totalWeightedMp : 3;
    let rawWeightedSum = 0;

    for (const row of bpmRows) {
      row.pos = clamp(row.pos + (3 - posAvg), 1, 5);
      row.role = clamp(row.role + (3 - roleAvg), 1, 5);
      const s = row.p.stats || {};
      const scale = 100 / Math.max(tmPace * (row.p.mpg / 48), 0.1);
      const orebG = s.oreb !== null && s.oreb !== undefined ? s.oreb : (s.reb || 0) * 0.27;
      const drebG = s.dreb !== null && s.dreb !== undefined ? s.dreb : Math.max((s.reb || 0) - orebG, 0);
      const ptT = (row.pos - 1) / 4;
      const rlT = (row.role - 1) / 4;
      const posConst = row.pos < 3 ? -0.818 * ((3 - row.pos) / 2) : 0;
      const roleConst = -2.774 * ((3 - row.role) / 2);

      row.rawBpm =
        0.860 * (s.pts || 0) * scale
        + lerp(-0.560, -0.780, rlT) * (s.fga || 0) * scale
        + lerp(-0.246, -0.343, rlT) * (s.fta || 0) * scale
        + 0.389 * (s.tpm || 0) * scale
        + lerp(0.580, 1.034, ptT) * (s.ast || 0) * scale
        - 0.964 * (s.tov || 0) * scale
        + lerp(0.613, 0.181, ptT) * orebG * scale
        + lerp(0.116, 0.181, ptT) * drebG * scale
        + lerp(1.369, 1.008, ptT) * (s.stl || 0) * scale
        + lerp(1.327, 0.703, ptT) * (s.blk || 0) * scale
        - 0.367 * (s.pf || 0) * scale
        + posConst
        + roleConst;
      rawWeightedSum += row.rawBpm * row.mp;
    }

    const rawTeamAvg = totalWeightedMp > 0 ? rawWeightedSum / totalWeightedMp : 0;
    const teamAdj = (tmNetRtg / 5) - rawTeamAvg;

    for (const row of bpmRows) {
      const p = row.p;
      const s = p.stats || {};
      const mp = row.mp;
      const perVal = lgAPer > 0 && paceAdjUper.has(p.id)
        ? round(paceAdjUper.get(p.id) * (15 / lgAPer), 1)
        : null;

      const bpmVal = row.rawBpm + teamAdj;
      const vorpVal = (bpmVal + 2.0) * (mp / Math.max(tmMP / 5, 1)) * (g / 82);

      // Dean Oliver Offensive & Defensive Win Shares
      const fg = (s.fgm || 0) * p.games;
      const fga = (s.fga || 0) * p.games;
      const tpm = (s.tpm || 0) * p.games;
      const ft = (s.ftm || 0) * p.games;
      const fta = (s.fta || 0) * p.games;
      const orebG = s.oreb !== null && s.oreb !== undefined ? s.oreb : (s.reb || 0) * 0.27;
      const drebG = s.dreb !== null && s.dreb !== undefined ? s.dreb : Math.max((s.reb || 0) - orebG, 0);
      const oreb = orebG * p.games;
      const dreb = drebG * p.games;
      const ast = (s.ast || 0) * p.games;
      const stl = (s.stl || 0) * p.games;
      const blk = (s.blk || 0) * p.games;
      const tov = (s.tov || 0) * p.games;
      const pf = (s.pf || 0) * p.games;
      const pts = (s.pts || 0) * p.games;

      const qAST = ((mp / Math.max(tmMP / 5, 1)) * (1.14 * ((tmAst - ast) / Math.max(tmFgm, 1))))
        + ((((tmAst / Math.max(tmMP, 1)) * mp * 5 - ast) / Math.max((tmFgm / Math.max(tmMP, 1)) * mp * 5 - fg, 0.001))
          * (1 - mp / Math.max(tmMP / 5, 1)));
      const ftPart = fta > 0 ? (1 - ((1 - ft / fta) ** 2)) * 0.4 * fta : 0;
      const fgPart = fga > 0 ? fg * (1 - 0.5 * ((pts - ft) / (2 * fga)) * qAST) : 0;
      const astPart = 0.5 * (((tmPts - tmFtm) - (pts - ft)) / Math.max(2 * (tmFga - fga), 1)) * ast;
      const teamOrbFactor = (tmOreb / Math.max(tmScPossAll, 1)) * tmOrWeight * tmPlayPct;
      const scPoss = (fgPart + astPart + ftPart) * (1 - teamOrbFactor) + (oreb * tmOrWeight * tmPlayPct);
      const fgxPoss = Math.max(fga - fg, 0) * (1 - 1.07 * tmOrPct);
      const ftxPoss = fta > 0 ? ((1 - ft / fta) ** 2) * 0.4 * fta : 0;
      const totPoss = scPoss + fgxPoss + ftxPoss + tov;
      const pprodFg = fga > 0 ? 2 * (fg + 0.5 * tpm) * (1 - 0.5 * ((pts - ft) / (2 * fga)) * qAST) : 0;
      const pprodAst = 2 * ((tmFgm - fg + 0.5 * (tmTpm - tpm)) / Math.max(tmFgm - fg, 1))
        * 0.5 * (((tmPts - tmFtm) - (pts - ft)) / Math.max(2 * (tmFga - fga), 1)) * ast;
      const pprodOrb = oreb * tmOrWeight * tmPlayPct * (tmPts / Math.max(tmScPossAll, 1));
      const pprod = (pprodFg + pprodAst + ft) * (1 - teamOrbFactor) + pprodOrb;
      const ows = (pprod - 0.92 * lgPPP * totPoss) / mppw;

      const stops1 = stl + blk * fmWt * (1 - 1.07 * dorPct) + dreb * (1 - fmWt);
      const stops2 = (((oppFga - oppFgm - tmBlk) / Math.max(tmMP, 1)) * fmWt * (1 - 1.07 * dorPct)
        + ((oppTov - tmStl) / Math.max(tmMP, 1))) * mp
        + (pf / Math.max(tmPf, 1)) * 0.4 * oppFta * ((1 - oppFtRatio) ** 2);
      const stopPct = ((stops1 + stops2) * tmMP) / Math.max(tmPoss * mp, 1);
      const drtg = tmDrtg + 0.2 * ((100 * oppPts / Math.max(oppScPossAll, 1)) * (1 - stopPct) - tmDrtg);
      const dws = ((mp / Math.max(tmMP, 1)) * tmPoss * (1.08 * lgPPP - drtg / 100)) / mppw;
      const ws = ows + dws;
      const ws48 = mp > 0 ? (48 * ws) / mp : null;

      computedById.set(p.id, {
        per: perVal,
        ows: round(ows, 1),
        dws: round(dws, 1),
        ws: round(ws, 1),
        ws48: round(ws48, 3),
        bpm: round(bpmVal, 1),
        vorp: round(vorpVal, 1),
      });
    }
  }

  return players.map((player) => {
    const extra = computedById.get(player.id);
    if (!extra) return player;
    return {
      ...player,
      advanced: {
        ...player.advanced,
        ...extra,
      },
    };
  });
}

module.exports = {
  parseEspnTeamReboundSplits,
  mergeReboundSplits,
  computeAdvancedLeagueStats,
};
