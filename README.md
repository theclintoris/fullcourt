# FullCourt

FullCourt is an NBA command center for Windows and Android. It follows the live slate, opens complete box scores, tracks nightly leaders, and goes deep on league history — team and player tables, standings, a record book, and a side-by-side Era Lab.

Built with Electron, React, Vite, and Capacitor. Live game data comes from ESPN's public JSON feeds. Historical tables and league context come from Basketball Reference. No API keys are required.

![FullCourt slate](screenshots/11-nav-slate.png)

## Download

Get the [Windows 1.6.0 builds](https://github.com/theclintoris/fullcourt/releases/tag/v1.6.0) or the [signed Android 1.6.1 APK](https://github.com/theclintoris/fullcourt/releases/download/v1.6.1/FullCourt-1.6.1-android.apk).

- **`FullCourt-Portable-1.6.0.exe`** — single-file Windows build.
- **`FullCourt-1.6.0-win-x64.zip`** — extract the folder and run `FullCourt.exe`.
- **`FullCourt-Setup-1.6.0.exe`** — standard Windows installer.

The Windows builds are unsigned, so Windows SmartScreen may show a warning on first launch. Choose **More info → Run anyway**, or run `Unblock-File` on the downloaded file. The League Pass button opens the official NBA site, where a subscription is needed to watch games.

## What it does

### Game center

- **Around the league** — browse the NBA slate by date, filter live/upcoming/final, and jump back to today.
- **Live spotlight** — the closest live game is promoted automatically, with the full slate underneath. Tip-off times are shown in New Zealand local time (NZDT/NZST); game dates follow the NBA schedule.
- **Live game detail** — team-color hero, score, clock, leaders, venue, officials and broadcast information. A **Watch on League Pass** button opens the official NBA League Pass site for subscribers.
- **Live box score** — traditional and derived advanced columns, team totals, starters/bench, and DNP notes. Live games poll every 12 seconds while the game window is open.
- **Play-by-play** — newest-first possession log with a scoring filter, period grouping, and running score.
- **Player drawer** — current-game line, TS%, eFG%, USG%, AST%, REB%, PIE, Game Score, season averages, advanced rates, last-five sparkline, game log, and bio.

### Favorite teams and game alerts

On first launch, FullCourt asks you to pick one or more favorite teams. You can skip setup and choose teams later under **Game alerts** using the bell in the title bar. FullCourt can notify you when a favorite team's game begins and the first time the margin is five points or fewer in the last five minutes of regulation or in overtime.

- **Windows** — keep FullCourt running to receive alerts. The app can be minimized.
- **Android** — allow FullCourt notifications and open the app before tip-off. Android can limit how long background updates run. If it stops the updates, reopen FullCourt.
- **Android home-screen widget** — add **FullCourt Live Scores** from your launcher’s widget picker. It follows the same favorites and displays the live score, game clock, and points, rebounds, and assists leaders. Tap the game counter to cycle when multiple favorites are playing. Tap the widget to open FullCourt.

### League desk

- **Daily Leaders** — live top-12 boards for points, rebounds, assists, steals, blocks, threes, free throws, field-goal percentage, turnovers, and fantasy score. Built from the day's live box scores and refreshed while games are in progress.
- **Stats** — sortable, searchable team and player-season tables from 1950 to today. Every displayed column can be sorted; teams include ratings, pace, and four factors, while players include per-game, advanced, and per-100 columns. Click a player row for a full statistical sheet.
- **Standings** — current or historical Eastern/Western conference tables with sortable seeds, records, percentages, games behind, scoring, differential, streaks, and last-ten form. Current-season standings refresh every minute while the app is open. Top six seeds and the 7–10 play-in band are marked.
- **Records** — single-game, single-season, career, playoff, and team record books with category filters and search. Regular-season season/career tables are bundled through November 2026; on launch FullCourt checks Basketball Reference for fresh all-time leaderboards and keeps the last good snapshot with a lossless merge. If the source is rate-limited, the app clearly labels the cached fallback and retries on a later launch.
- **Era Lab** — put two to four player-seasons side by side. Compare raw per-game production, per-100 possession rates, advanced metrics, and transparent era-adjusted scoring and efficiency indexes.

Under **Records → Teams → Franchise records**, browse all 30 teams by current or former name. Each profile includes regular-season and playoff win–loss totals, title seasons, single-game and single-season records, streaks, and every completed season's results and per-game stats. The current season appears separately when ESPN standings are available.

Under **Records → Player search**, look up more than 5,000 NBA and BAA players. Each profile has five views for regular-season game highs, playoff game highs, season highs, full playoff runs and career totals. The record book includes shooting makes, attempts and rates, traditional box-score stats, Game Score, effective field goal percentage, true shooting, and season PER and BPM.

In **Compare Players**, select two to five players in the archive. Each player has a column, with stat names down the left. Compare personal records, choose a regular season for each player to see per-game stats, or compare career totals and per-game averages for the regular season and playoffs.

**NBA Cup** shows the current six groups, qualification status, point differential, knockout fixtures, and past winners, MVPs and All-Tournament teams. **NBA History** covers all 80 completed seasons from 1946–47 through 2025–26, with a sortable season index, award winners, regular-season stat leaders, conference champions and MVPs, and NBA champions and Finals MVPs.

Advanced game metrics are derived locally. Era adjustments are experimental and clearly labeled; they are context, not a claim about who would win.

## Screens

| Daily Leaders | Era Lab |
| --- | --- |
| ![Daily leaders](screenshots/12-daily-leaders.png) | ![Era Lab](screenshots/18-era-lab.png) |

| Standings | Franchise records |
| --- | --- |
| ![Standings](screenshots/16-standings.png) | ![Franchise records](screenshots/23-records-team.png) |

| Android — Scores | Android — Daily Leaders |
| --- | --- |
| ![Android scores](screenshots/41-android-release.png) | ![Android daily leaders](screenshots/39-android-daily-loaded.png) |

| Android — Stats | Android — Era Lab |
| --- | --- |
| ![Android stats](screenshots/33-android-stats.png) | ![Android Era Lab](screenshots/40-android-era-loaded.png) |

More captures are in [`screenshots/`](screenshots/).

## Run locally

Requirements: Node.js 20+ and npm.

```bash
npm install
npm start
```

`npm start` builds the renderer and launches the desktop app. To launch an already-built app:

```bash
npm run app
```

## Test

```bash
npm test
```

The offline suite covers advanced-stat formulas, PIE distribution, box-score sorting, ESPN normalizers, season helpers, era math, daily-leader aggregation, Basketball Reference table parsing, and standings parsing. It does not require network access.

## Build a Windows release

```bash
npm run installer   # NSIS installer
npm run portable    # single portable .exe
npm run dist        # both
```

Artifacts are written to `release/`:

- `FullCourt-Setup-1.5.0.exe`
- `FullCourt-Portable-1.5.0.exe`
- `FullCourt-1.5.0-win-x64.zip` — unpack-and-run folder build

The Windows release is unsigned, so Windows SmartScreen may warn on first launch.

## Build the Android app

The Android target is a Capacitor wrapper around the same React UI. It talks to ESPN and Basketball Reference through a native HTTP adapter, so the renderer keeps its strict CSP.

Requirements: JDK 21 and Android SDK platform 35 with build-tools 34.0.0. Add your signing key details to `android/keystore.properties` (ignored by git), then:

```bash
npm run mobile:sync
cd android
./gradlew.bat assembleRelease --no-daemon
```

The APK is written to `android/app/build/outputs/apk/release/app-release.apk`. The signed Android APK is also available in the download section above. Android may ask you to allow installs from your browser or file manager the first time.

## Data

Live game data:

- `site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard`
- `site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=…`
- `site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/…`
- `site.web.api.espn.com/apis/v2/sports/basketball/nba/standings`

Historical team/player tables and league context:

- `basketball-reference.com` season and player tables, fetched on demand by the Electron main process
- Duo, trio, quad, and best-five rankings use [ESPN team player stats](https://www.espn.com/nba/team/stats/_/name/lal) for newer seasons and a bundled archive of team stints from 1949–50 through 2025–26. All Time compares team seasons and displays the season for each group. Per-game rankings add the players' individual averages for the selected team. Rebuild the archive from the Basketball Reference CSV extract with [the duo stats build script](scripts/build-duo-seasons.py).

Record book:

- a current bundled Basketball Reference baseline (regular-season season and career lists through 2026-11-01, scoring through March 2026) plus a launch-time refresh of the full all-time leaderboards
- curated league-wide team records
- a franchise archive through 2025–26, including BAA and ABA seasons where applicable. Results come from [Basketball Reference](https://www.basketball-reference.com/teams/) and [StatMuse](https://www.statmuse.com/nba/team/toronto-raptors-51/history), with per-game stats from the [Basketball Reference extract on Kaggle](https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats). Rebuild the archive with [the franchise records script](scripts/build-franchise-records.py).
- franchise game records and postseason win–loss totals from [FiveThirtyEight's NBA Elo archive](https://github.com/fivethirtyeight/data/tree/master/nba-elo), [Eoin Moore's game logs](https://www.kaggle.com/datasets/eoinamoore/historical-nba-data-and-player-box-scores), and ESPN schedules. The build verifies each regular-season game log against the franchise's season record.
- offline player profiles through 16 November 2026, with completed playoff runs through 2025–26. The archive combines [Basketball Reference-derived historical box scores](https://www.kaggle.com/datasets/gonzalogigena/nba-all-time-stats), [season totals and advanced stats](https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats), [recent game logs](https://www.kaggle.com/datasets/eoinamoore/historical-nba-data-and-player-box-scores), and ESPN box scores. See [the player records build script](scripts/build-player-records.py).
- NBA History uses the [official NBA Guide](https://cdn.nba.com/manage/2026/10/2026-27-NBA-Guide_v2.pdf) and the season totals archive. [History build script](scripts/build-nba-history.py)
- NBA Cup standings and knockout games come from ESPN. Cup results and honors come from the [NBA Cup winners archive](https://www.nba.com/news/history-emirates-nba-cup-winners-index).
- Statistical Outliers uses the same game logs and season totals as the player record book. The dated offline snapshot ranks games by their raw stat or by the difference from the player's season or career average for that game type. [Outliers build script](scripts/build-statistical-outliers.py)

The renderer has no network access. HTML runs behind a strict CSP, `connect-src` is disabled, and all live requests pass through context-isolated preload IPC. Responses are cached in the main process with stale-cache fallback when a feed is unavailable. Basketball Reference rate limits are respected with a serial request queue. On Android, the same service bundle runs inside the app and routes requests through Capacitor's native HTTP bridge; no browser CORS permission is used.

FullCourt is not affiliated with the NBA, ESPN, Basketball Reference, or Kaggle. Team names, logos, and player images belong to their respective owners.

## Project layout

```text
electron/
  main.cjs            Electron window, IPC, external-link and permission policy
  preload.cjs         window.fullcourt bridge
  nba-service.cjs     ESPN fetch, normalization, caching, live game/player DTOs
  league-service.cjs  BBR team/player tables, standings, daily leaders, era context
src/
  App.jsx             App shell and page routing
  components/         Game center, league pages, tables, drawer, Era Lab
  hooks/              Live scoreboard/game polling and league-data hooks
  lib/                API bridge, formatting, advanced-stat engine, era math
  data/records.json   Packaged record-book snapshot
  styles/             League-page styles loaded after the base visual system
  mobile/             Capacitor bridge and generated service bundle
scripts/
  capture.cjs         Game-center screenshot smoke test
  capture-league.cjs  League-page screenshot smoke test with local fixtures or live data
  build-records-kaggle.py
  build-mobile-service.mjs
  make-icon.py
  verify-packaged.mjs Packaged Windows smoke test
tests/                Node test runner suites
android/              Generated Capacitor Android project
build/                App icons
```

## Notes and limitations

- Live scoreboard polling runs every 20 seconds while the app is visible and a live game exists. Daily Leaders polls every 30 seconds while games are live. Open game detail polls every 12 seconds while live and every 30 seconds before tip-off.
- Historical stats depend on Basketball Reference being reachable. When it rate-limits or is unavailable, FullCourt shows the error and retains any cached response; it does not invent numbers.
- The record book ships with a current baseline and refreshes its 42 all-time leaderboards from Basketball Reference on launch when the source is available. If the source is rate-limited, the app labels the last good snapshot and retries on a later launch. Regular-season single-season and career lists are current through 2026-11-01; playoff lists are the last archived 2023-24 snapshot until a live refresh succeeds.
- ESPN occasionally publishes placeholder or delayed data; FullCourt presents the feed as-is and marks the last update time.
- Official player-tracking data (synergy, hustle, shot charts) is not available from the public sources used here.
- The desktop app targets Windows x64 with NSIS and portable builds. The Android project targets API 23+ and can be packaged as a self-signed APK for sideloading.
