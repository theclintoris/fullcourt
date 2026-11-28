"""Generate the NBA History archive from the official 2026–27 NBA Guide and Player Totals.csv.

Usage: python scripts/build-nba-history.py path/to/guide.pdf path/to/Player-Totals.csv
Requires PyMuPDF. Guide: https://cdn.nba.com/manage/2026/10/2026-27-NBA-Guide_v2.pdf
Player totals: https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats
"""

import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import pymupdf


AWARDS = [
    ('mvp', 'Most Valuable Player'), ('roy', 'Rookie of the Year'),
    ('dpoy', 'Defensive Player of the Year'), ('sixth', 'Sixth Man of the Year'),
    ('mip', 'Most Improved Player'), ('clutch', 'Clutch Player of the Year'),
    ('coach', 'Coach of the Year'), ('executive', 'Executive of the Year'),
    ('hustle', 'Hustle Award'), ('sportsmanship', 'Sportsmanship Award'),
    ('teammate', 'Teammate of the Year'), ('citizenship', 'J. Walter Kennedy Citizenship Award'),
    ('community', 'Community Assist Award'), ('justice', 'Social Justice Champion'),
    ('allStar', 'All-Star Game MVP'),
]
LEADERS = {
    'PTS': 'Points', 'REB': 'Rebounds', 'AST': 'Assists', 'SPG': 'Steals', 'BPG': 'Blocks',
    'FG%': 'Field goal percentage', 'FT%': 'Free throw percentage', '3P%': 'Three-point percentage',
    'MIN': 'Minutes', 'PF': 'Personal fouls', 'DQ': 'Disqualifications',
}
TOTAL_LEADERS = {'x3p': 'Three-pointers made', 'fg': 'Field goals made', 'ft': 'Free throws made', 'tov': 'Turnovers'}
CITIES = {
    'Boston': 'Boston Celtics', 'Chicago': 'Chicago Bulls', 'Cleveland': 'Cleveland Cavaliers',
    'Dallas': 'Dallas Mavericks', 'Denver': 'Denver Nuggets', 'Detroit': 'Detroit Pistons',
    'Fort Wayne': 'Fort Wayne Pistons', 'Golden State': 'Golden State Warriors', 'Houston': 'Houston Rockets',
    'Indiana': 'Indiana Pacers', 'LA Lakers': 'Los Angeles Lakers', 'Miami': 'Miami Heat',
    'Milwaukee': 'Milwaukee Bucks', 'Minneapolis': 'Minneapolis Lakers', 'New Jersey': 'New Jersey Nets',
    'New York': 'New York Knicks', 'Oklahoma City': 'Oklahoma City Thunder', 'Orlando': 'Orlando Magic',
    'Phoenix': 'Phoenix Suns', 'Portland': 'Portland Trail Blazers', 'Rochester': 'Rochester Royals',
    'San Antonio': 'San Antonio Spurs', 'San Francisco': 'San Francisco Warriors',
    'Seattle': 'Seattle SuperSonics', 'St. Louis': 'St. Louis Hawks', 'Syracuse': 'Syracuse Nationals',
    'Toronto': 'Toronto Raptors', 'Utah': 'Utah Jazz',
}
WEST = {
    'Dallas', 'Denver', 'Golden State', 'Houston', 'LA Lakers', 'Oklahoma City',
    'Phoenix', 'Portland', 'San Antonio', 'Seattle', 'Utah',
}
SEASON_ROW = re.compile(r'^\s*(\d{4})(-\d{2})?\s*[—–]\s*(.+?)\s*$')
FINALS_ROW = re.compile(
    r'^\s*(\d{4})\s*\n[^\n]+\n\s*\*?\s*([^\n]+?)\s*\([^\n]+\)\s*\n'
    r'\s*\*?\s*([^\n]+?)\s*\([^\n]+\)\s*\n\s*(4-[0-3])', re.M,
)


def team_name(city, year):
    if city == 'Chicago' and year == 1947:
        return 'Chicago Stags'
    if city == 'Baltimore':
        return 'Baltimore Bullets'
    if city == 'Washington':
        return 'Washington Capitols' if year == 1949 else 'Washington Bullets'
    if city == 'Philadelphia':
        return 'Philadelphia Warriors' if year <= 1962 else 'Philadelphia 76ers'
    return CITIES[city]


def is_west(city, year):
    return city in WEST or (city == 'Milwaukee' and year in {1971, 1974})


def split_sections(text, headings):
    sections = []
    for heading in headings:
        before, text = text.split(f'\n{heading}\n', 1)
        sections.append(before)
    return [*sections, text]


def award_rows(text):
    awards = defaultdict(list)
    year = None
    for line in text.splitlines():
        match = SEASON_ROW.match(line)
        if match:
            year = int(match[1]) + bool(match[2])
            awards[year].append(match[3].removesuffix(' (tie)'))
        elif year and (line.strip().endswith(' (tie)') or (
            year == 2020 and awards[year][0].startswith('Harrison Barnes') and line.strip().endswith(')')
        )):
            awards[year].append(line.strip().removesuffix(' (tie)'))
    return awards


def parse_awards(pages):
    mvp, coach, roy, _ = split_sections(pages[100], [
        'NBA COACH OF THE YEAR', 'NBA ROOKIE OF THE YEAR', 'NBA MOST VALUABLE PLAYER',
    ])
    _, mip, sixth, clutch, hustle, dpoy = split_sections(pages[101], [
        'NBA MOST IMPROVED PLAYER', 'NBA SIXTH MAN OF THE YEAR', 'NBA CLUTCH PLAYER OF THE YEAR',
        'NBA HUSTLE AWARD', 'NBA DEFENSIVE PLAYER OF THE YEAR',
    ])
    _, east, west_and_exec, all_star, finals, _ = split_sections(pages[102], [
        'NBA EASTERN CONFERENCE FINALS MVP', 'NBA WESTERN CONFERENCE FINALS MVP',
        'NBA BASKETBALL EXECUTIVE OF THE YEAR', 'NBA ALL-STAR GAME MOST VALUABLE PLAYER',
        'NBA FINALS MOST VALUABLE PLAYER',
    ])
    west, executive = west_and_exec.split('\n1972-73', 1)
    _, community, justice, citizenship, teammate, sportsmanship = split_sections(pages[103], [
        'BOB LANIER COMMUNITY ASSIST AWARD', 'KAREEM ABDUL-JABBAR SOCIAL JUSTICE CHAMPION AWARD',
        'J. WALTER KENNEDY CITIZENSHIP AWARD', 'TWYMAN-STOKES TEAMMATE OF THE YEAR AWARD', 'NBA SPORTSMANSHIP AWARD',
    ])
    return {key: award_rows(value) for key, value in {
        'mvp': mvp, 'coach': coach, 'roy': roy, 'mip': mip, 'sixth': sixth, 'clutch': clutch,
        'hustle': hustle, 'dpoy': dpoy, 'eastMvp': east, 'westMvp': west,
        'executive': '1972-73' + executive, 'allStar': all_star, 'finalsMvp': finals,
        'community': community, 'justice': justice, 'citizenship': citizenship, 'teammate': teammate,
        'sportsmanship': sportsmanship,
    }.items()}


def parse_leaders(pages):
    leaders = defaultdict(dict)
    for page in range(122, 128):
        lines = pages[page].splitlines()
        stat = None
        for index, line in enumerate(lines[:-1]):
            if line.strip().startswith('Season'):
                fields = line.split()
                stat = fields[-1] if len(fields) > 1 else lines[index + 1].strip()
                continue
            match = SEASON_ROW.match(line)
            if not match or stat not in LEADERS:
                continue
            year = int(match[1]) + 1
            raw = match[3]
            if not re.fullmatch(r'[\d,.]+', raw):
                continue
            winners = [lines[index + 1].strip()]
            for extra in lines[index + 2:]:
                if not extra.strip():
                    continue
                if not extra.strip().endswith('(tie)') or SEASON_ROW.match(extra):
                    break
                winners.append(extra.strip())
            value = f'{float(raw) * 100:.1f}%' if stat.endswith('%') else raw
            unit = '' if stat.endswith('%') else 'per game' if '.' in raw else 'total'
            leaders[year][LEADERS[stat]] = [value, unit, [name.removesuffix(' (tie)') for name in winners]]
    return leaders


def supplement_totals(file, leaders):
    seasons = defaultdict(lambda: defaultdict(list))
    with file.open(encoding='utf-8-sig', newline='') as source:
        for row in csv.DictReader(source):
            year = int(row['season'])
            if year <= 2026 and row['lg'] in {'NBA', 'BAA'}:
                seasons[year][row['player_id']].append(row)
    for year, players in seasons.items():
        for key, label in TOTAL_LEADERS.items():
            best = 0
            winners = []
            for stints in players.values():
                summary = next((row for row in stints if re.fullmatch(r'TOT|\d+TM', row['team'])), None)
                stats = [summary] if summary else stints
                value = sum(int(float(row[key])) for row in stats if row[key] not in {'NA', ''})
                if value <= 0 or value < best:
                    continue
                if value > best:
                    best, winners = value, []
                teams = [row['team'] for row in stints if not re.fullmatch(r'TOT|\d+TM', row['team'])]
                winners.append(f"{stints[0]['player']}, {'/'.join(teams)}".rstrip(', '))
            if winners:
                leaders[year][label] = [f'{best:,}', 'total', sorted(set(winners))]


def main():
    with pymupdf.open(sys.argv[1]) as guide:
        pages = {i: guide[i - 1].get_text() for i in [*range(100, 104), *range(122, 128), 179, 180]}
    awards = parse_awards(pages)
    leaders = parse_leaders(pages)
    supplement_totals(Path(sys.argv[2]), leaders)
    finals = FINALS_ROW.findall(pages[179] + '\n' + pages[180])
    assert [int(year) for year, *_ in finals] == list(range(1947, 2027))
    seasons = []
    for raw_year, champion, runner_up, result in finals:
        year = int(raw_year)
        data = {
            'year': year, 'champion': team_name(champion, year), 'runnerUp': team_name(runner_up, year),
            'result': result, 'finalsMvp': awards['finalsMvp'].get(year, []),
            'awards': {key: awards[key][year] for key, _ in AWARDS if year in awards[key]},
            'leaders': [[label, *leaders[year][label]] for label in [*LEADERS.values(), *TOTAL_LEADERS.values()]
                        if label in leaders[year]],
        }
        if year >= 1971:
            assert is_west(champion, year) != is_west(runner_up, year), (year, champion, runner_up)
            east, west = (runner_up, champion) if is_west(champion, year) else (champion, runner_up)
            data.update(east=team_name(east, year), west=team_name(west, year),
                        eastMvp=awards['eastMvp'].get(year, []), westMvp=awards['westMvp'].get(year, []))
        seasons.append(data)
    assert all(row['leaders'] for row in seasons)
    assert awards['mvp'][2026] == ['Shai Gilgeous-Alexander, Oklahoma City']
    assert awards['finalsMvp'][2026] == ['Jalen Brunson, New York']
    assert awards['executive'][2026] == ['Brad Stevens, Boston']
    assert len(awards['roy'][1995]) == 2
    target = Path(__file__).resolve().parents[1] / 'src' / 'data' / 'nba-history.json'
    lines = '\n'.join('    ' + json.dumps(row, ensure_ascii=False) + (',' if index < len(seasons) - 1 else '')
                      for index, row in enumerate(seasons))
    target.write_text('{"awards": ' + json.dumps(AWARDS) + ',\n  "seasons": [\n' + lines + '\n  ]\n}\n', encoding='utf-8')


if __name__ == '__main__':
    main()
