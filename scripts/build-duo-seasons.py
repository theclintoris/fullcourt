"""Build the NBA duo archive from the Basketball Reference CSV extract.

Usage: python scripts/build-duo-seasons.py PLAYER_TOTALS.csv TEAM_STATS_PER_GAME.csv 2026
Source: https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats
"""
import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATEGORIES = json.loads((ROOT / 'electron/duo-categories.json').read_text(encoding='utf-8'))
LOGO_CODES = {
    'BRK': 'bkn', 'CHO': 'cha', 'GSW': 'gs', 'NOP': 'no', 'NYK': 'ny',
    'PHO': 'phx', 'SAS': 'sa', 'UTA': 'utah', 'WAS': 'wsh',
}


def write_json(path, data):
    path.write_text(
        json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8',
    )


def read_csv(path):
    with open(path, encoding='utf-8-sig', newline='') as source:
        yield from csv.DictReader(source)


def build(player_file, team_file, through):
    names = {
        (int(row['season']), row['abbreviation']): row['team']
        for row in read_csv(team_file) if row['lg'] == 'NBA'
    }
    seasons = defaultdict(lambda: defaultdict(list))
    for row in read_csv(player_file):
        year = int(row['season'])
        code = row['team']
        if row['lg'] != 'NBA' or not 1950 <= year <= through or not re.fullmatch(r'[A-Z]{3}', code):
            continue
        if code == 'TOT' or not int(row['g']):
            continue
        if (year, code) not in names:
            raise ValueError(f'Missing team name for {year} {code}')
        seasons[year][code].append([
            row['player_id'], row['player'], int(row['g']),
            *[int(row[key]) if row[key].isdigit() else None for key, _, _ in CATEGORIES],
        ])

    output = ROOT / 'src/data/duo-seasons'
    output.mkdir(parents=True, exist_ok=True)
    for year, teams in sorted(seasons.items()):
        data = [
            [code, names[year, code], LOGO_CODES.get(code, code.lower()), sorted(players)]
            for code, players in sorted(teams.items())
        ]
        write_json(output / f'{year}.json', data)

    franchises = json.loads((ROOT / 'src/data/franchise-records.json').read_text(encoding='utf-8'))
    write_json(ROOT / 'electron/duo-teams.json', [
        {key: team[key] for key in ('espnId', 'name', 'logoCode')}
        for team in franchises['teams']
    ])


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2], int(sys.argv[3]))
