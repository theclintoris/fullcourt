const fs = require('node:fs');
const path = require('node:path');
const { teams } = require('../src/data/franchise-records.json');
const directory = path.join(__dirname, '../src/data/duo-seasons');
const result = {};
for (const file of fs.readdirSync(directory)) {
  const year = Number(file.slice(0, 4));
  const label = `${year - 1}-${String(year).slice(-2)}`;
  const entries = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
  for (const [code, name] of entries) {
    const record = teams.flatMap((team) => team.seasons)
      .find((season) => season.season === label && season.team === name);
    if (record) {
      result[year] ??= {};
      result[year][code] = [record.wins, record.losses, record.playoffWins, record.playoffLosses];
    }
  }
}
fs.writeFileSync(path.join(__dirname, '../src/data/team-win-rates.json'), JSON.stringify(result) + '\n');
