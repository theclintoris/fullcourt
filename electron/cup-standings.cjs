'use strict';

const { load } = require('cheerio');
const { ServiceError } = require('./nba-service.cjs');

const STAT_COLUMNS = { W: 'wins', L: 'losses', PCT: 'winPct', PF: 'pointsFor', PA: 'pointsAgainst', DIFF: 'differential' };
const FLAGS = { y: 'Group winner', x: 'Qualified', e: 'Eliminated' };

function parseCupStandings(html) {
  const $ = load(html);
  const title = $('title').text();
  const season = title.match(/\b(\d{4})[-–](\d{2})\s+NBA Cup Standings\b/i);
  const groups = [];
  for (const conference of $('.standings__table').toArray()) {
    const name = $(conference).find('.Table__Title').first().text().trim();
    if (!/^(Eastern|Western) Conference$/.test(name)) continue;
    const [teams, stats] = $(conference).find('table').toArray();
    const statsByRow = new Map($(stats).find('tbody tr[data-idx]').toArray().map((row) => [$(row).attr('data-idx'), row]));
    let group;
    let columns = [];
    for (const node of $(teams).find('tbody tr[data-idx]').toArray()) {
      const row = $(node);
      const statsRow = $(statsByRow.get(row.attr('data-idx')));
      if (row.hasClass('subgroup-headers')) {
        const groupName = row.text().trim();
        if (!/^Group [A-C]$/.test(groupName)) continue;
        group = { name: `${name.startsWith('East') ? 'East' : 'West'} ${groupName}`, teams: [] };
        groups.push(group);
        columns = statsRow.children().toArray().map((cell) => STAT_COLUMNS[$(cell).text().trim()]);
        continue;
      }
      const abbreviation = row.find('abbr').text().trim();
      const displayName = row.find('abbr').attr('title');
      const slug = row.find('a').first().attr('href')?.match(/\/name\/([a-z]+)\//)?.[1];
      if (!group || !displayName || !abbreviation || !slug) continue;
      const line = Object.fromEntries(statsRow.children().toArray().flatMap((cell, index) => {
        const value = $(cell).text().trim().replace(/,/g, '');
        return columns[index] && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value)
          ? [[columns[index], Number(value)]]
          : [];
      }));
      if (!Number.isInteger(line.wins) || !Number.isInteger(line.losses)) continue;
      const flag = row.find('.team-link > .dib').first().text().trim().split(/\s+/)[0];
      group.teams.push({
        abbreviation, displayName, logo: `https://a.espncdn.com/i/teamlogos/nba/500/${slug}.png`,
        status: FLAGS[flag] || '', ...line,
      });
    }
  }
  if (!season || groups.length !== 6 || groups.some(({ teams }) => teams.length !== 5) ||
      new Set(groups.flatMap(({ teams }) => teams.map(({ abbreviation }) => abbreviation))).size !== 30) {
    throw new ServiceError('ESPN did not return complete NBA Cup group standings.', 'UPSTREAM_DATA');
  }
  return { year: Number(season[1]), season: `${season[1]}-${season[2]}`, groups };
}

module.exports = { parseCupStandings };
