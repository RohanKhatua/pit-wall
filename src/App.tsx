import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIRST_SEASON, type RaceSummary } from '../shared/api';
import { detectBattles } from '../shared/battles';
import type { RaceBundle } from '../shared/race';
import { Battles } from './components/Battles';
import { LiveBoard } from './components/LiveBoard';
import { LapChart } from './components/LapChart';
import { Picker } from './components/Picker';
import { ReplayPitWindow } from './components/PitWindow';
import { Replay } from './components/Replay';
import { Strategy } from './components/Strategy';
import { Summary } from './components/Summary';
import { fetchRace, fetchSeason, latestFinished, roundNumbers } from './lib/api';
import { driverStyles } from './lib/colour';
import { raceDate } from './lib/format';
import { raceOnNow } from '../shared/live';
import { useLiveTiming } from './lib/useLiveTiming';

const THIS_YEAR = new Date().getUTCFullYear();

/** ?year=2025&race=9939, so a race can be linked to; &live=1 shows live timing even between sessions. */
function readUrl(): { year: number | null; race: number | null; live: boolean } {
  const q = new URLSearchParams(location.search);
  const n = (k: string) => (q.get(k) && Number.isInteger(Number(q.get(k))) ? Number(q.get(k)) : null);
  return { year: n('year'), race: n('race'), live: q.get('live') === '1' };
}

function writeUrl(year: number, race: number) {
  const q = new URLSearchParams({ year: String(year), race: String(race) });
  if (new URLSearchParams(location.search).get('live') === '1') q.set('live', '1');
  if (location.search !== `?${q}`) history.replaceState(null, '', `?${q}`);
}

interface Season {
  year: number;
  races?: RaceSummary[];
  error?: string;
}

interface Loaded {
  key: number;
  race?: RaceBundle;
  error?: string;
}

export default function App() {
  const [initial] = useState(readUrl);
  const [year, setYear] = useState(initial.year ?? THIS_YEAR);
  const [season, setSeason] = useState<Season | null>(null);
  const [sessionKey, setSessionKey] = useState<number | null>(initial.race);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [hovered, setHovered] = useState<number | null>(null);
  /** The replay's lap, per race; a race opens on its last lap, the final picture. */
  const [replay, setReplay] = useState<{ key: number | null; lap: number }>({ key: null, lap: 0 });
  /** This season's races, to know when one is on; and the clock that decides it. */
  const [thisSeason, setThisSeason] = useState<RaceSummary[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    fetchSeason(THIS_YEAR)
      .then(setThisSeason)
      .catch(() => {});
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const live = useLiveTiming(initial.live || raceOnNow(thisSeason, now) !== null);
  /** Set once someone picks a season, so the page never overrides their choice. */
  const picked = useRef(initial.year !== null);

  const races = season?.year === year ? (season.races ?? null) : null;
  const seasonError = season?.year === year ? (season.error ?? null) : null;

  // The season's races; open on its latest finished race unless one is chosen.
  useEffect(() => {
    let live = true;
    fetchSeason(year)
      .then((list) => {
        if (!live) return;
        const latest = latestFinished(list);
        // Before this season's first race, open on last season's finale.
        if (!latest && year === THIS_YEAR && !picked.current && year > FIRST_SEASON) {
          setYear(year - 1);
          return;
        }
        setSeason({ year, races: list });
        setSessionKey((key) => (key !== null && list.some((r) => r.sessionKey === key) ? key : (latest?.sessionKey ?? null)));
      })
      .catch((err: Error) => live && setSeason({ year, error: err.message }));
    return () => {
      live = false;
    };
  }, [year]);

  useEffect(() => {
    if (sessionKey === null) return;
    const ctrl = new AbortController();
    writeUrl(year, sessionKey);
    fetchRace(sessionKey, ctrl.signal)
      .then((race) => setLoaded({ key: sessionKey, race }))
      .catch((err: Error) => !ctrl.signal.aborted && setLoaded({ key: sessionKey, error: err.message }));
    return () => ctrl.abort();
  }, [sessionKey, year]);

  const current = loaded?.key === sessionKey ? loaded : null;
  const race = current?.race
    ? { state: 'ready' as const, value: current.race }
    : current?.error
      ? { state: 'error' as const, message: current.error }
      : { state: 'loading' as const };
  const chooseRace = (key: number | null) => {
    setSessionKey(key);
    setSelected([]);
  };

  const bundle = race.state === 'ready' ? race.value : null;
  const styles = useMemo(() => (bundle ? driverStyles(bundle.drivers) : new Map()), [bundle]);
  const battles = useMemo(() => (bundle ? detectBattles(bundle) : []), [bundle]);
  const highlight = hovered !== null && !selected.includes(hovered) ? [...selected, hovered] : selected;
  const toggle = (n: number) => setSelected((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s, n]));
  const summary = races?.find((r) => r.sessionKey === sessionKey);
  const lap = bundle ? (replay.key === bundle.sessionKey ? replay.lap : bundle.totalLaps) : 0;
  const bundleKey = bundle?.sessionKey ?? null;
  const setLap = useCallback((l: number) => setReplay({ key: bundleKey, lap: l }), [bundleKey]);

  return (
    <div className="page">
      <header className="masthead">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <p className="brand-name">Pit Wall</p>
            <p className="brand-tag">Race strategy, replayed</p>
          </div>
        </div>
        <Picker
          year={year}
          thisYear={THIS_YEAR}
          races={races}
          sessionKey={sessionKey}
          onYear={(y) => {
            picked.current = true;
            chooseRace(null);
            setYear(y);
          }}
          onRace={chooseRace}
        />
      </header>

      <main>
        {live && <LiveBoard live={live} />}
        {seasonError && (
          <p className="error">
            Couldn't load the {year} season: {seasonError}
          </p>
        )}
        {races && races.length > 0 && !latestFinished(races) && sessionKey === null && (
          <p className="empty">No race of the {year} season has finished yet.</p>
        )}

        <section className="race-head" aria-live="polite">
          <p className="kicker">
            {summary ? `Round ${roundNumbers(races!).get(summary.sessionKey)} · ${year}` : year}
            {bundle?.location ? ` · ${bundle.location}` : ''}
          </p>
          <h1>{bundle?.name ?? summary?.name ?? 'Loading the race…'}</h1>
          {bundle && (
            <p className="race-meta">
              {raceDate(bundle.dateStart)} · {bundle.totalLaps} laps · {bundle.drivers.length} cars
            </p>
          )}
        </section>

        {race.state === 'loading' && sessionKey !== null && <Loading />}
        {race.state === 'error' && <p className="error">{race.message}</p>}

        {bundle && (
          <>
            <Summary race={bundle} styles={styles} />
            {bundle.notes.length > 0 && (
              <ul className="notes">
                {bundle.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}

            {bundle.totalLaps > 0 && (
              <section className="panel" aria-labelledby="replay-h">
                <div className="panel-head">
                  <h2 id="replay-h">
                    <span className="num-label">01</span> Timing
                  </h2>
                  <p>
                    The race as the pit wall saw it, lap by lap. Press play, or drag to any lap; the charts below follow. Purple is the
                    fastest lap so far, green a driver's own best. Tap a car to trace it.
                  </p>
                </div>
                <Replay
                  race={bundle}
                  battles={battles}
                  styles={styles}
                  lap={lap}
                  onLap={setLap}
                  highlight={highlight}
                  onHover={setHovered}
                  onToggle={toggle}
                  onSelect={setSelected}
                />
              </section>
            )}

            {bundle.totalLaps > 0 && (
              <section className="panel" aria-labelledby="pit-h">
                <div className="panel-head">
                  <h2 id="pit-h">
                    <span className="num-label">02</span> Pit window
                  </h2>
                  <p>
                    What the pit wall works out at this lap: where each car would rejoin if it stopped now, the order once
                    everyone has made their stops, and who is close enough to attack.
                  </p>
                </div>
                <ReplayPitWindow race={bundle} lap={lap} styles={styles} marked={highlight} />
              </section>
            )}

            <section className="panel" aria-labelledby="battles-h">
              <div className="panel-head">
                <h2 id="battles-h">
                  <span className="num-label">03</span> Undercuts and overcuts
                </h2>
                <p>
                  Two cars within two places and five seconds of each other, both stopping within three laps. Who boxed first, and
                  who led once both had stopped. Tap one to trace the pair below.
                </p>
              </div>
              <Battles race={bundle} battles={battles} styles={styles} selected={selected} onSelect={setSelected} />
            </section>

            <section className="panel" aria-labelledby="lap-h">
              <div className="panel-head">
                <h2 id="lap-h">
                  <span className="num-label">04</span> Lap chart
                </h2>
                <p>
                  Position at the end of every lap. Rings are pit stops; shaded laps ran behind a safety car, a virtual safety car
                  or a red flag. Second cars of a team are dashed.
                </p>
                <Selection race={bundle} selected={selected} onClear={() => setSelected([])} />
              </div>
              {bundle.totalLaps > 0 ? (
                <LapChart race={bundle} styles={styles} lap={lap} highlight={highlight} onHover={setHovered} onToggle={toggle} />
              ) : (
                <p className="empty">No lap timing for this race.</p>
              )}
            </section>

            <section className="panel" aria-labelledby="tyre-h">
              <div className="panel-head">
                <h2 id="tyre-h">
                  <span className="num-label">05</span> Tyre strategy
                </h2>
                <p>Every stint by compound, in finishing order. Numbers on the right are stationary times in seconds.</p>
                <Legend />
              </div>
              <Strategy race={bundle} styles={styles} lap={lap} highlight={highlight} onHover={setHovered} onToggle={toggle} />
            </section>
          </>
        )}
      </main>

      <footer className="colophon">
        <p>
          Timing from <a href="https://openf1.org">OpenF1</a>, an open-source API; live timing from Formula 1's own live timing
          feed. Pit Wall is an unofficial fan project, not associated with Formula 1 or its companies.
        </p>
        <p>
          <a href="https://github.com/RohanKhatua/pit-wall">Source</a> · <a href="https://rohankhatua.dev">rohankhatua.dev</a>
        </p>
      </footer>
    </div>
  );
}

function Selection({ race, selected, onClear }: { race: RaceBundle; selected: number[]; onClear: () => void }) {
  if (selected.length === 0) return <p className="hint">Hover or tap a line to pick a car out.</p>;
  const codes = selected.map((n) => race.drivers.find((d) => d.number === n)?.code ?? n).join(', ');
  return (
    <p className="hint">
      Tracing <strong>{codes}</strong>{' '}
      <button type="button" className="link-button" onClick={onClear}>
        Clear
      </button>
    </p>
  );
}

function Legend() {
  const items = [
    ['soft', 'Soft'],
    ['medium', 'Medium'],
    ['hard', 'Hard'],
    ['intermediate', 'Inter'],
    ['wet', 'Wet'],
  ];
  return (
    <ul className="legend" aria-label="Compounds">
      {items.map(([k, label]) => (
        <li key={k}>
          <i className={`swatch stint-${k}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function Loading() {
  return (
    <div className="loading" role="status">
      <span className="loading-bar" />
      Fetching timing data. A race nobody has opened yet takes a few seconds while OpenF1 is asked for it.
    </div>
  );
}
