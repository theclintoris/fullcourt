"""Build the offline game outlier leaderboards from the player-record source files.

Usage: python scripts/build-statistical-outliers.py SOURCE_DIR [RECENT_ESPN_BOX_SCORES]
Optional ESPN box scores must be completed regular-season NBA games from the
ongoing season, named YYYY-MM-DD-GAME_ID.json, after the game-log cutoff.
"""
import csv
import heapq
import importlib.util
import json
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('records', Path(__file__).with_name('build-player-records.py'))
records = importlib.util.module_from_spec(spec)
spec.loader.exec_module(records)

METRICS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm', 'fgm', 'ftm', 'tov', 'oreb', 'dreb']
RANKINGS = ['high', 'season', 'career']
LIMIT = 10
COMPLETED = 2026


def offer(heap, entry):
    if len(heap) < LIMIT:
        heapq.heappush(heap, entry)
    elif entry > heap[0]:
        heapq.heapreplace(heap, entry)


def averages(totals):
    # The denominator for each stat includes only games where that stat was tracked.
    return tuple(totals.sums[key] / totals.covered[key] if totals.covered[key] else None for key in METRICS)


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf8')


def build(source, recent_boxscores):
    players, _ = records.read_seasons(source, COMPLETED)
    with tempfile.TemporaryFile(mode='w+t', encoding='utf8', newline='') as spool:
        writer = csv.writer(spool)

        def collect(player, year, date, team, opponent, stats, playoff):
            if playoff:
                player.playoffs[year].add(stats, team)
            writer.writerow([id(player), year, int(playoff), date, team, opponent, *(stats[key] for key in METRICS)])

        records.historical_games(source, players, collect)
        through = records.modern_games(source, players, COMPLETED, collect, recent_boxscores)
        print(f'Game data collected through {through}', flush=True)

        names, seasons, careers = {}, {}, {}
        for player in players.values():
            player_id = id(player)
            names[player_id] = player.name
            for phase, lines in enumerate([player.seasons, player.playoffs]):
                career = records.Totals()
                for year, totals in lines.items():
                    seasons[player_id, year, phase] = averages(totals)
                    career.merge(totals)
                careers[player_id, phase] = averages(career)

        spool.seek(0)
        boards = defaultdict(list)
        missing = (None,) * len(METRICS)
        for sequence, row in enumerate(csv.reader(spool)):
            player_id, year, phase = map(int, row[:3])
            date, team, opponent = row[3:6]
            season_avg = seasons.get((player_id, year, phase), missing)
            career_avg = careers[player_id, phase]
            for index, raw in enumerate(row[6:]):
                if not raw or float(raw) <= 0:
                    continue
                value = int(float(raw))
                season, career = season_avg[index], career_avg[index]
                scores = (value, value - season if season is not None else 0,
                          value - career if career is not None else 0)
                for mode, score in enumerate(scores):
                    if score <= 0:
                        continue
                    heap = boards[year, phase, index, mode]
                    order = (score, value, date, -sequence)
                    if len(heap) < LIMIT or order > heap[0][0]:
                        offer(heap, (order, [names[player_id], date, team, opponent, value,
                                            round(season, 6) if season is not None else None,
                                            round(career, 6) if career is not None else None, year]))

    for (year, phase, index, mode), heap in list(boards.items()):
        for entry in heap:
            offer(boards['all-time', phase, index, mode], entry)
    output = records.ROOT / 'src' / 'data' / 'statistical-outliers'
    output.mkdir(exist_ok=True)
    years = sorted({year for year, _, _, _ in boards if isinstance(year, int)}, reverse=True)
    for year in ['all-time', *years]:
        write(output / f'{year}.json', [
            [[[entry for _, entry in sorted(boards[year, phase, index, mode], reverse=True)]
              for mode in range(len(RANKINGS))] for index in range(len(METRICS))]
            for phase in range(2)
        ])
    write(output / 'index.json', {
        'through': through, 'years': years, 'metrics': [[key, records.STATS[key][0]] for key in METRICS],
        'rankings': RANKINGS,
    })


if __name__ == '__main__':
    build(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
