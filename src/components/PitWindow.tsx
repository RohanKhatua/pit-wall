import { useEffect, useMemo, useState } from 'react';
import type { LiveFlag, LiveView } from '../../shared/live';
import type { RaceBundle } from '../../shared/race';
import {
  aroundLap,
  DEFAULT_PIT_LOSS,
  liveLapTime,
  liveRunners,
  pitLossOf,
  replayLapTime,
  replayRunners,
  strategyAt,
  type Fight,
  type LiveHistory,
  type Runner,
  type Strategy,
} from '../../shared/strategy';
import { flagAt, lapTimeFloor, towerAt } from '../../shared/timeline';
import { fetchRace, fetchSeason } from '../lib/api';
import type { DriverStyle } from '../lib/colour';

export interface Car {
  code: string;
  colour: string;
}

interface Props {
  strategy: Strategy;
  runners: Runner[];
  cars: Map<number, Car>;
  lapTime: number;
  /** Where the pit loss figure comes from, in words: "measured in this race". */
  lossSource: string;
  neutral: 'SC' | 'VSC' | 'RED' | null;
  /** Cars marked elsewhere on the page; the first one is the circle's default. */
  marked: number[];
}

/**
 * The pit wall's three questions, answered from the timing: where would this car
 * come out if it stopped now (the circle), what's the order once everyone has
 * stopped (net positions), and who can attack (striking distance).
 */
export function PitWindow({ strategy, runners, cars, lapTime, lossSource, neutral, marked }: Props) {
  const [picked, setPicked] = useState<number | null>(null);
  const running = new Set(runners.map((r) => r.driver));
  const focus =
    [picked, ...marked].find((n): n is number => n !== null && running.has(n) && strategy.rejoins.has(n)) ??
    runners.find((r) => strategy.rejoins.has(r.driver))?.driver ??
    null;
  const code = (n: number) => cars.get(n)?.code ?? String(n);

  if (runners.length === 0 || focus === null || lapTime <= 0) {
    return <p className="empty">The pit window opens once the cars have crossed the line.</p>;
  }

  return (
    <div className="pit-window">
      <Circle
        strategy={strategy}
        runners={runners}
        cars={cars}
        lapTime={lapTime}
        focus={focus}
        onFocus={setPicked}
        neutral={neutral}
        lossSource={lossSource}
      />
      <div className="pw-side">
        <NetTable strategy={strategy} cars={cars} focus={focus} onFocus={setPicked} />
        <Fights fights={strategy.fights} code={code} neutral={neutral} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The circle of doom

const SIZE = 340;
const C = SIZE / 2;
const R = 110;
/** Label rings outside the circle, and the room (px along the ring) a label needs. */
const LEVELS = 4;
const LABEL_GAP = 30;
const labelRadius = (level: number) => R + 16 + level * 14;

function Circle({
  strategy,
  runners,
  cars,
  lapTime,
  focus,
  onFocus,
  neutral,
  lossSource,
}: {
  strategy: Strategy;
  runners: Runner[];
  cars: Map<number, Car>;
  lapTime: number;
  focus: number;
  onFocus: (n: number) => void;
  neutral: Props['neutral'];
  lossSource: string;
}) {
  const rejoin = strategy.rejoins.get(focus)!;
  const me = runners.find((r) => r.driver === focus)!;
  const code = (n: number) => cars.get(n)?.code ?? String(n);
  const from = aroundLap(me.behind!, lapTime);
  const sweep = Math.min(strategy.pitLoss / lapTime, 0.98);
  const to = aroundLap(rejoin.behind, lapTime);

  // Who it would drop behind: the cars inside the arc.
  const passedBy = new Set(
    runners
      .filter((r) => r.driver !== focus && r.behind !== null && r.behind > me.behind! && r.behind <= rejoin.behind)
      .map((r) => r.driver),
  );

  // Step crowded labels outwards: each takes the innermost ring where it clears the last label there.
  const placed = runners
    .filter((r) => r.behind !== null)
    .map((r) => ({ r, at: aroundLap(r.behind!, lapTime) }))
    .sort((a, b) => a.at - b.at);
  const level = new Map<number, number>();
  const lastAt: number[] = [];
  for (const p of placed) {
    const clear = (l: number) => lastAt[l] === undefined || (p.at - lastAt[l]!) * 2 * Math.PI * labelRadius(l) >= LABEL_GAP;
    let l = 0;
    while (l < LEVELS - 1 && !clear(l)) l++;
    if (!clear(l)) l = lastAt.indexOf(Math.min(...lastAt));
    lastAt[l] = p.at;
    level.set(p.r.driver, l);
  }

  const deg = (f: number) => f * 360;
  const point = (f: number, radius: number) =>
    [C + radius * Math.sin(f * 2 * Math.PI), C - radius * Math.cos(f * 2 * Math.PI)] as const;
  const [ax, ay] = point(from, R);
  const [bx, by] = point(from + sweep, R);
  const arc = `M ${ax} ${ay} A ${R} ${R} 0 ${sweep > 0.5 ? 1 : 0} 1 ${bx} ${by}`;

  return (
    <figure className={`doom${neutral ? ` doom-${neutral.toLowerCase()}` : ''}`}>
      <div className="doom-dial">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="img"
          aria-label={`The lap as a circle, leader at the top. ${code(focus)} would rejoin P${rejoin.position}.`}
        >
          <circle className="doom-ring" cx={C} cy={C} r={R} />
          <line className="doom-line" x1={C} y1={C - R - 7} x2={C} y2={C - R + 7} />
          <path className="doom-arc" d={arc} />
          {placed.map(({ r, at }) => {
            const car = cars.get(r.driver);
            const isFocus = r.driver === focus;
            const lift = labelRadius(level.get(r.driver) ?? 0);
            return (
              <g
                key={r.driver}
                className={`doom-car${isFocus ? ' focus' : ''}${passedBy.has(r.driver) ? ' passed' : ''}`}
                style={{ transform: `rotate(${deg(at)}deg)` }}
                role="button"
                tabIndex={0}
                aria-label={`${car?.code ?? r.driver}, P${r.position}. Show where it would rejoin.`}
                onClick={() => onFocus(r.driver)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onFocus(r.driver))}
              >
                <circle cx={C} cy={C - R} r={isFocus ? 8 : 6} fill={car?.colour ?? '#6b6b6b'} />
                <text x={C} y={C - lift} style={{ transform: `rotate(${-deg(at)}deg)` }}>
                  {car?.code ?? r.driver}
                </text>
              </g>
            );
          })}
          <g className="doom-ghost" style={{ transform: `rotate(${deg(to)}deg)` }} aria-hidden="true">
            <circle cx={C} cy={C - R} r={8} />
          </g>
        </svg>
        <figcaption className="doom-answer">
          <span className="doom-q">If {code(focus)} pits now</span>
          <span className="doom-p">P{rejoin.position}</span>
          <span className="doom-why">
            {rejoin.free
              ? 'A free stop: no places lost'
              : rejoin.ahead
                ? `${rejoin.ahead.by.toFixed(1)} s behind ${code(rejoin.ahead.driver)}`
                : 'Still in the lead'}
            {rejoin.after && (
              <>
                {' '}
                and {rejoin.after.by.toFixed(1)} s ahead of {code(rejoin.after.driver)}
              </>
            )}
          </span>
        </figcaption>
      </div>
      <p className="doom-note">
        {neutral === 'RED'
          ? 'Red flag: cars can change tyres in the pit lane for free.'
          : neutral
            ? `${neutral === 'SC' ? 'Safety car' : 'Virtual safety car'}: a stop costs about ${strategy.pitLoss.toFixed(0)} s instead of the usual.`
            : `A stop costs about ${strategy.pitLoss.toFixed(1)} s, ${lossSource}. The red arc is that time; tap a car to move it.`}
      </p>
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Net positions

/** Rows shown before "Show all". */
const NET_ROWS = 10;

function NetTable({
  strategy,
  cars,
  focus,
  onFocus,
}: {
  strategy: Strategy;
  cars: Map<number, Car>;
  focus: number;
  onFocus: (n: number) => void;
}) {
  const [all, setAll] = useState(false);
  const owing = strategy.net.some((n) => n.owes > 0);
  // The chosen car always shows, even when the list is cut short.
  const rows = all ? strategy.net : strategy.net.filter((n, i) => i < NET_ROWS || n.driver === focus);
  return (
    <section className="pw-block">
      <h3>Net positions</h3>
      <p className="pw-lede">
        {owing
          ? 'The order once every car has made the stop the rules still require: two dry compounds per race.'
          : 'Every car has made its required stop, so the order on track is the net order.'}
      </p>
      <table className="net">
        <thead>
          <tr>
            <th scope="col">Net</th>
            <th scope="col">Driver</th>
            <th scope="col">On track</th>
            {owing && <th scope="col">Stop to make</th>}
            <th scope="col">If it pits</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const car = cars.get(n.driver);
            const moved = n.position - n.net;
            const rejoin = strategy.rejoins.get(n.driver);
            return (
              <tr key={n.driver} className={n.driver === focus ? 'focus' : ''} onClick={() => onFocus(n.driver)}>
                <td className="num net-pos">{n.net}</td>
                <td>
                  <span className="drv">
                    <i className="tick" style={{ background: car?.colour }} />
                    <strong>{car?.code ?? n.driver}</strong>
                  </span>
                </td>
                <td className="num">
                  P{n.position}
                  {moved !== 0 && (
                    <span className={moved > 0 ? 'chg-up' : 'chg-down'}>
                      {' '}
                      {moved > 0 ? '▲' : '▼'}
                      {Math.abs(moved)}
                    </span>
                  )}
                </td>
                {owing && <td>{n.owes > 0 ? <span className="owes">1 stop</span> : ''}</td>}
                <td className="num">{rejoin ? `P${rejoin.position}` : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {strategy.net.length > NET_ROWS && (
        <button type="button" className="more" onClick={() => setAll(!all)}>
          {all ? `Show the top ${NET_ROWS}` : `Show all ${strategy.net.length}`}
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Striking distance

/** At most this many fights are listed, front of the field first. */
const MAX_FIGHTS = 6;

function Fights({ fights, code, neutral }: { fights: Fight[]; code: (n: number) => string; neutral: Props['neutral'] }) {
  const shown = [...fights].sort((a, b) => (a.laps ?? 99) - (b.laps ?? 99)).slice(0, MAX_FIGHTS);
  return (
    <section className="pw-block">
      <h3>Striking distance</h3>
      {neutral ? (
        <p className="pw-lede">The field is neutralised, so the gaps don't count until it goes green.</p>
      ) : shown.length === 0 ? (
        <p className="pw-lede">Nobody is within a second of the car ahead, or closing fast enough to get there.</p>
      ) : (
        <ul className="fights">
          {shown.map((f) => (
            <li key={`${f.attacker}-${f.defender}`} className={f.laps === 0 ? 'strike' : ''}>
              <span className="fight-cars">
                <strong>{code(f.attacker)}</strong> on {code(f.defender)}
              </span>
              <span className="num fight-gap">{f.gap.toFixed(1)} s</span>
              <span className="fight-call">
                {f.laps === 0
                  ? 'Within a second'
                  : `Gaining ${f.closing!.toFixed(1)} s a lap, there in ${f.laps} lap${f.laps === 1 ? '' : 's'}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The replay's pit window, at the replay's lap

export function ReplayPitWindow({
  race,
  lap,
  styles,
  marked,
}: {
  race: RaceBundle;
  lap: number;
  styles: Map<number, DriverStyle>;
  marked: number[];
}) {
  const measured = useMemo(() => pitLossOf(race), [race]);
  const floor = useMemo(() => lapTimeFloor(race), [race]);
  const cars = useMemo(
    () => new Map(race.drivers.map((d) => [d.number, { code: d.code, colour: styles.get(d.number)?.colour ?? d.colour }])),
    [race, styles],
  );
  const view = useMemo(() => {
    const rows = towerAt(race, lap, floor);
    const runners = replayRunners(race, rows, lap);
    const lapTime = replayLapTime(rows) ?? 0;
    const flag = flagAt(race, lap);
    const neutral = flag === 'SC' || flag === 'VSC' || flag === 'RED' ? flag : null;
    const strategy = strategyAt({
      runners,
      lapTime,
      pitLoss: measured ?? DEFAULT_PIT_LOSS,
      neutral,
      lap,
      totalLaps: race.totalLaps,
    });
    return { runners, lapTime, neutral, strategy };
  }, [race, lap, floor, measured]);

  return (
    <PitWindow
      strategy={view.strategy}
      runners={view.runners}
      cars={cars}
      lapTime={view.lapTime}
      lossSource={measured === null ? 'a typical figure' : "measured from this race's green-flag stops"}
      neutral={view.neutral}
      marked={marked}
    />
  );
}

// ---------------------------------------------------------------------------
// The live board's pit window

/** What a stop cost at last year's race at this track, once it has loaded; null if there isn't one. */
function useLastYearPitLoss(meeting: string | null): number | null {
  const [found, setFound] = useState<{ meeting: string; loss: number | null } | null>(null);
  useEffect(() => {
    if (!meeting) return;
    const ctrl = new AbortController();
    const year = new Date().getUTCFullYear() - 1;
    fetchSeason(year)
      .then((races) => races.find((r) => !r.cancelled && r.name === meeting))
      .then((race) => (race ? fetchRace(race.sessionKey, ctrl.signal).then(pitLossOf) : null))
      .then((loss) => setFound({ meeting, loss }))
      .catch(() => !ctrl.signal.aborted && setFound({ meeting, loss: null }));
    return () => ctrl.abort();
  }, [meeting]);
  return found?.meeting === meeting ? found.loss : null;
}

const LIVE_NEUTRAL: Partial<Record<LiveFlag, 'SC' | 'VSC' | 'RED'>> = { SC: 'SC', VSC: 'VSC', VSC_ENDING: 'VSC', RED: 'RED' };

export function LivePitWindow({ view, history, marked }: { view: LiveView; history: LiveHistory; marked: number[] }) {
  const lastYear = useLastYearPitLoss(view.session?.meeting ?? null);
  const cars = useMemo(() => new Map(view.rows.map((r) => [r.number, { code: r.code, colour: r.colour }])), [view]);
  const runners = useMemo(() => liveRunners(view.rows, history), [view, history]);
  const lapTime = liveLapTime(view.rows) ?? 0;
  const neutral = LIVE_NEUTRAL[view.flag] ?? null;
  const strategy = useMemo(
    () =>
      strategyAt({
        runners,
        lapTime,
        pitLoss: lastYear ?? DEFAULT_PIT_LOSS,
        neutral,
        lap: view.lap?.current ?? 0,
        totalLaps: view.lap?.total ?? 0,
      }),
    [runners, lapTime, lastYear, neutral, view.lap],
  );
  return (
    <PitWindow
      strategy={strategy}
      runners={runners}
      cars={cars}
      lapTime={lapTime}
      lossSource={lastYear === null ? 'a typical figure' : "measured at last year's race here"}
      neutral={neutral}
      marked={marked}
    />
  );
}
