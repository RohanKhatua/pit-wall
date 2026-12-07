# Pit Wall

**Race strategy, replayed.** Pick any Grand Prix since 2023 and see how it was
won from the pit wall: who made the undercut work, who stayed out and
overcut, and what every car ran on.

Live at **[pitwall.rohankhatua.dev](https://pitwall.rohankhatua.dev)**.

- **Timing dashboard.** The race as a timing screen at any lap: a tower with
  gap, interval, last lap (purple for the fastest so far, green for a
  driver's best), tyre and age, and stops, plus a race-control feed of stops,
  safety cars, lead changes, fastest laps and undercut verdicts. Press play
  to watch it unfold, or drag to any lap; the charts follow with a cursor.
  On a phone the controls stay pinned while you scroll the tower.
- **Undercut / overcut detector.** Every pair of cars that ran close and
  stopped within a few laps of each other, judged: "Overcut worked: ANT
  jumped RUS (lap 35 vs 34)", with the gap before and after and the time
  gained through the stops.
- **Lap chart.** Every car's position at the end of every lap, in team
  colours, with pit stops ringed and safety car, VSC and red flag laps
  shaded. Hover or tap a line to pick a car out.
- **Tyre strategy.** Every stint by compound (soft red, medium yellow, hard
  white, inter green, wet blue) in finishing order, with stationary times.
- **Summary.** Winner, fastest lap, stops and safety cars at a glance.

Links carry the race (`?year=2026&race=11428`), so you can send one.

## How the detector decides

The detector is a pure function, [`shared/battles.ts`](shared/battles.ts),
tested against four real races in [`test/fixtures`](test/fixtures) plus
synthetic ones. For two cars A and B:

1. **Both stopped for tyres, 1 to 3 laps apart.** Same-lap stops aren't a
   strategy battle; drive-throughs (a pit visit with no new stint) don't count.
2. **They were racing.** At the line at the end of the lap *before* the first
   stop they were on the same lap, within 2 places and 5 seconds. The car
   behind is the attacker.
3. **Nothing else interferes.** Neither car stops again between that lap and
   the end of the second stopper's out-lap.
4. **The verdict.** At the line at the end of the second stopper's out-lap
   (both now on new tyres), the attacker is either ahead (it worked) or
   still behind (it failed). Attacker stopped first: undercut. Defender
   stopped first and the attacker stayed out: overcut.
5. **Time gained** is the attacker's gap at the line before, minus the gap
   after, so it includes in-laps, stops and out-laps.

Battles whose stops fell under a safety car, VSC or red flag are kept but
flagged: a cheap stop proves little about strategy.

The dashboard is another pure module, [`shared/timeline.ts`](shared/timeline.ts):
`towerAt(race, lap)` and `raceEvents(race, battles)`, tested against the same
fixtures.

Positions come from line-crossing times, not the timing tower, so a lap is
judged where it ends. OpenF1 sometimes misses a lap row or has a lap start
that disagrees with the lap times either side; `shared/race.ts` cross-checks
the timestamps and interpolates single missing laps rather than letting a
car jump ten places for one lap.

## How it works

- **Vite + React + TypeScript** single-page app, charts as hand-drawn SVG.
- **Cloudflare Worker** at `/api/*` (static assets for everything else,
  `run_worker_first: ["/api/*"]`):
  - `GET /api/races?year=2025`: the season's Grands Prix.
  - `GET /api/race/<session_key>`: one race, built from OpenF1's sessions,
    drivers, laps, stints, pit, position, race control and results endpoints
    into one compact lap-indexed bundle.
- **Edge caching** with the Cache API: a finished race is cached for 30 days
  (10 minutes in the first two days, while timing settles), past seasons for
  a week, the current season for an hour. Simultaneous misses share one
  build, and calls to OpenF1 are paced to its free limits (3 a second, 30 a
  minute). A per-IP rate limit keeps one client from walking every race.

## Run it

Needs [Bun](https://bun.sh).

```sh
bun install
bun dev          # app and Worker together, on http://localhost:5173
bun run test     # vitest: race building, the detector, the timeline, upstream pacing
bun run lint && bun run typecheck
bun run build
```

`bun scripts/fixture.ts <session_key> <name>` saves a real race from OpenF1
as a test fixture.

Deploys run from `main` only, through `.github/workflows/deploy.yml`.

## Data and credit

Timing data comes from [OpenF1](https://openf1.org), a free, open-source API
for Formula 1 data. Pit Wall is an unofficial fan project. It is not
associated in any way with the Formula 1 companies; F1, FORMULA ONE and
related marks are trademarks of Formula One Licensing B.V.
