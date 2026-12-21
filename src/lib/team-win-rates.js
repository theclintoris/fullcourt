import history from '../data/team-win-rates.json';

const ESPN_CODES = { PHO: 'PHX', BRK: 'BKN', CHO: 'CHA', NOP: 'NO', NYK: 'NY', SAS: 'SA', GSW: 'GS', UTA: 'UTAH', WAS: 'WSH' };

export function teamWinRates(year, code, standings = []) {
  const record = history[year]?.[code];
  const live = standings.find((team) => team.abbreviation === code || team.abbreviation === ESPN_CODES[code]);
  const regular = record ? record[0] + record[1] : live ? live.wins + live.losses : 0;
  const playoffs = record ? record[2] + record[3] : 0;
  return {
    regularWinPct: regular ? (record ? record[0] : live.wins) / regular * 100 : null,
    playoffWinPct: playoffs ? record[2] / playoffs * 100 : null,
  };
}
