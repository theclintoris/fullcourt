import assert from 'node:assert/strict';
import test from 'node:test';
import archive from '../src/data/nba-history.json' with { type: 'json' };
import cupHistory from '../src/data/nba-cup-history.json' with { type: 'json' };
import snapshot from '../src/data/nba-cup-snapshot.json' with { type: 'json' };
import standings from '../electron/cup-standings.cjs';

test('the history archive covers completed seasons and preserves actual award boundaries', () => {
  assert.deepEqual(archive.seasons.map(({ year }) => year), Array.from({ length: 80 }, (_, i) => 1947 + i));
  const byYear = new Map(archive.seasons.map((row) => [row.year, row]));
  assert.equal(byYear.get(1947).champion, 'Philadelphia Warriors');
  assert.equal(byYear.get(1947).east, undefined);
  assert.deepEqual(byYear.get(1968).finalsMvp, []);
  assert.match(byYear.get(1969).finalsMvp[0], /Jerry West/);
  assert.equal(byYear.get(1971).west, 'Milwaukee Bucks');
  assert.deepEqual(byYear.get(2021).eastMvp, []);
  assert.match(byYear.get(2022).eastMvp[0], /Jayson Tatum/);
  assert.equal(byYear.get(2026).champion, 'New York Knicks');
  assert.equal(byYear.get(2026).west, 'San Antonio Spurs');
  assert.match(byYear.get(2026).westMvp[0], /Victor Wembanyama/);
  assert.match(byYear.get(2026).finalsMvp[0], /Jalen Brunson/);
  assert.equal(byYear.get(1995).awards.roy.length, 2);
  assert.deepEqual(byYear.get(2026).leaders.find(([label]) => label === 'Points').slice(1, 3), ['33.5', 'per game']);
});

test('Cup history includes the champion, MVP and all-tournament team for each completed edition', () => {
  assert.deepEqual(cupHistory.map(({ year }) => year), [2025, 2024, 2023]);
  assert.equal(cupHistory[0].mvp, 'Jalen Brunson');
  assert.ok(cupHistory.every(({ team }) => team.length === 5));
});

test('Cup standings preserve source order, clinch status and missing stats', () => {
  const conferences = ['Eastern', 'Western'].map((side, s) => {
    let teams = '';
    let stats = '';
    for (const [group, name] of ['A', 'B', 'C'].entries()) {
      const row = group * 6;
      teams += `<tr class="subgroup-headers" data-idx="${row}"><td>Group ${name}</td></tr>`;
      stats += `<tr data-idx="${row}"><td>W</td><td>L</td><td>PCT</td><td>PF</td><td>PA</td><td>DIFF</td></tr>`;
      for (let team = 1; team <= 5; team += 1) {
        const code = `T${s}${group}${team}`;
        teams += `<tr data-idx="${row + team}"><td class="team-link"><span class="dib">y --</span>
          <a href="/nba/team/_/name/det/detroit"><abbr title="Team ${code}">${code}</abbr></a></td></tr>`;
        stats += `<tr data-idx="${row + team}"><td>3</td><td>1</td><td>.750</td><td>429</td><td>383</td><td>+46</td></tr>`;
      }
    }
    return `<section class="standings__table"><h2 class="Table__Title">${side} Conference</h2>
      <table><tbody>${teams}</tbody></table><table><tbody>${stats}</tbody></table></section>`;
  });
  const html = `<title>NBA Standings - 2026-27 NBA Cup Standings - ESPN</title>${conferences.join('')}`;
  const parsed = standings.parseCupStandings(html);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.groups[0].name, 'East Group A');
  assert.equal(parsed.groups[0].teams[0].status, 'Group winner');
  assert.equal(parsed.groups[0].teams[0].differential, 46);
  assert.equal(standings.parseCupStandings(html.replace('<td>+46</td>', '<td>—</td>')).groups[0].teams[0].differential, undefined);
  assert.throws(() => standings.parseCupStandings(html.replace('>T001</abbr>', '>T002</abbr>')), /complete NBA Cup/);
  assert.equal(snapshot.groups.flatMap(({ teams }) => teams).length, 30);
});
