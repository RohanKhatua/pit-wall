import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PitBattle } from '../../shared/battles';
import type { RaceBundle } from '../../shared/race';
import { flagAt, lapTimeFloor, raceEvents, towerAt, type Flag, type RaceEvent, type TowerRow } from '../../shared/timeline';
import { COMPOUND, type DriverStyle } from '../lib/colour';
import { lapTime } from '../lib/format';

interface Props {
  race: RaceBundle;
  battles: PitBattle[];
  styles: Map<number, DriverStyle>;
  lap: number;
  onLap: (lap: number) => void;
  highlight: number[];
  onHover: (driver: number | null) => void;
  onToggle: (driver: number) => void;
  onSelect: (drivers: number[]) => void;
}

/** Milliseconds per lap at each playback speed. */
const SPEEDS = [
  { label: '1×', ms: 1400 },
  { label: '2×', ms: 700 },
  { label: '4×', ms: 300 },
] as const;

type Column = 'gap' | 'interval' | 'last';

const FLAG_LABEL: Record<Flag, string> = {
  GRID: 'Grid',
  GREEN: 'Green',
  SC: 'Safety car',
  VSC: 'VSC',
  RED: 'Red flag',
  CHEQUERED: 'Chequered',
};

/** The race as a timing screen: a tower and race control, at any lap, with playback. */
export function Replay({ race, battles, styles, lap, onLap, highlight, onHover, onToggle, onSelect }: Props) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [column, setColumn] = useState<Column>('gap');
  const total = race.totalLaps;
  const floor = useMemo(() => lapTimeFloor(race), [race]);
  const events = useMemo(() => raceEvents(race, battles), [race, battles]);
  const rows = useMemo(() => towerAt(race, lap, floor), [race, lap, floor]);
  const flag = flagAt(race, lap);
  const ms = SPEEDS[speed]!.ms;

  // One lap per tick; stop at the flag.
  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => {
      onLap(Math.min(lap + 1, total));
      if (lap + 1 >= total) setPlaying(false);
    }, ms);
    return () => clearTimeout(id);
  }, [playing, lap, ms, total, onLap]);

  const play = () => {
    if (playing) return setPlaying(false);
    if (lap >= total) onLap(0);
    setPlaying(true);
  };
  const jump = (to: number) => {
    setPlaying(false);
    onLap(Math.max(0, Math.min(total, to)));
  };
  const step = (by: number) => jump(lap + by);

  const shown = events.filter((e) => e.lap <= lap).reverse();
  const lit = new Set(highlight);

  return (
    <div className="replay">
      <div className={`deck flag-${flag.toLowerCase()}`}>
        <div className="deck-row">
          <button type="button" className="play" onClick={play} aria-label={playing ? 'Pause' : lap >= total ? 'Replay from the start' : 'Play'}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <p className="lap-count" aria-live="off">
            <span className="lap-word">{lap === 0 ? 'Grid' : 'Lap'}</span>
            <span className="num">
              <strong>{lap === 0 ? '—' : lap}</strong>/{total}
            </span>
          </p>
          <span className="flag-pill">
            <i aria-hidden="true" />
            {FLAG_LABEL[flag]}
          </span>
          <div className="speed segmented" role="group" aria-label="Playback speed">
            {SPEEDS.map((s, i) => (
              <button key={s.label} type="button" aria-pressed={speed === i} onClick={() => setSpeed(i)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="deck-row scrub-row">
          <button type="button" className="step" onClick={() => step(-1)} disabled={lap <= 0} aria-label="Previous lap">
            ‹
          </button>
          <div className="scrub">
            <div className="scrub-track" aria-hidden="true">
              {race.neutralisations.map((n) => (
                <span
                  key={`${n.kind}-${n.fromLap}`}
                  className={`scrub-band band-${n.kind.toLowerCase()}`}
                  style={{ left: `${((n.fromLap - 1) / total) * 100}%`, width: `${((n.toLap - n.fromLap + 1) / total) * 100}%` }}
                />
              ))}
              <span className="scrub-fill" style={{ width: `${(lap / Math.max(total, 1)) * 100}%` }} />
            </div>
            <input
              type="range"
              min={0}
              max={total}
              step={1}
              value={lap}
              aria-label="Lap"
              aria-valuetext={lap === 0 ? 'Grid' : `Lap ${lap} of ${total}`}
              onChange={(e) => jump(Number(e.target.value))}
            />
          </div>
          <button type="button" className="step" onClick={() => step(1)} disabled={lap >= total} aria-label="Next lap">
            ›
          </button>
        </div>
      </div>

      <div className="board">
        <div className="tower-wrap">
          <div className="tower-cols segmented" role="group" aria-label="Timing column">
            {(
              [
                ['gap', 'Gap'],
                ['interval', 'Interval'],
                ['last', 'Last lap'],
              ] as const
            ).map(([c, label]) => (
              <button key={c} type="button" aria-pressed={column === c} onClick={() => setColumn(c)}>
                {label}
              </button>
            ))}
          </div>
          <Tower
            race={race}
            rows={rows}
            styles={styles}
            lap={lap}
            column={column}
            lit={lit}
            animateMs={Math.min(450, ms * 0.6)}
            onHover={onHover}
            onToggle={onToggle}
          />
        </div>

        <section className="feed" aria-label="Race control">
          <h3>
            Race control <span className="num">{shown.length}</span>
          </h3>
          {shown.length === 0 ? (
            <p className="feed-empty">Nothing yet. Press play.</p>
          ) : (
            <ol>
              {shown.map((e, i) => (
                <FeedItem key={`${e.lap}-${e.kind}-${e.text}-${i}`} event={e} current={e.lap === lap} onSelect={onSelect} onLap={jump} />
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tower

interface TowerProps {
  race: RaceBundle;
  rows: TowerRow[];
  styles: Map<number, DriverStyle>;
  lap: number;
  column: Column;
  lit: Set<number>;
  animateMs: number;
  onHover: (driver: number | null) => void;
  onToggle: (driver: number) => void;
}

function Tower({ race, rows, styles, lap, column, lit, animateMs, onHover, onToggle }: TowerProps) {
  const byNumber = useMemo(() => new Map(race.drivers.map((d) => [d.number, d])), [race]);
  const body = useRef<HTMLTableSectionElement>(null);
  const tops = useRef(new Map<string, number>());

  // Rows slide to their new places (FLIP): measure, jump back, then ease forward.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<string, number>();
    for (const tr of el.querySelectorAll<HTMLTableRowElement>('tr[data-key]')) {
      const key = tr.dataset.key!;
      const top = tr.offsetTop;
      next.set(key, top);
      const before = tops.current.get(key);
      if (still || before === undefined || before === top) continue;
      tr.style.transition = 'none';
      tr.style.transform = `translateY(${before - top}px)`;
      void tr.offsetHeight;
      tr.style.transition = `transform ${animateMs}ms cubic-bezier(.2,.7,.2,1)`;
      tr.style.transform = '';
    }
    tops.current = next;
  }, [rows, animateMs]);

  return (
    <table className={`tower show-${column}`}>
      <thead>
        <tr>
          <th className="c-pos" scope="col">
            Pos
          </th>
          <th className="c-chg" scope="col">
            <span className="sr">Places gained</span>
          </th>
          <th className="c-drv" scope="col">
            Driver
          </th>
          <th className="c-gap" scope="col">
            Gap
          </th>
          <th className="c-int" scope="col">
            Int
          </th>
          <th className="c-last" scope="col">
            Last lap
          </th>
          <th className="c-tyre" scope="col">
            Tyre
          </th>
          <th className="c-pits" scope="col">
            Pits
          </th>
        </tr>
      </thead>
      <tbody ref={body} onPointerLeave={() => onHover(null)}>
        {rows.map((r) => {
          const d = byNumber.get(r.driver)!;
          const on = lit.has(r.driver);
          const c = r.tyre ? COMPOUND[r.tyre.compound] : null;
          return (
            <tr
              key={r.driver}
              data-key={r.driver}
              className={`${on ? 'lit' : ''}${r.out ? ' out' : ''}${r.pitting ? ' pitting' : ''}`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(r.driver)}
              onClick={() => onToggle(r.driver)}
              aria-selected={on}
            >
              <td className="c-pos num">{r.position ?? r.out}</td>
              <td className="c-chg num">
                <Change value={lap === 0 ? null : r.change} />
              </td>
              <td className="c-drv">
                <span className="drv">
                  <i className="tick" style={{ background: styles.get(r.driver)?.colour }} />
                  <strong>{d.code}</strong>
                  <span className="drv-name">{d.name}</span>
                </span>
              </td>
              <td className="c-gap num">{r.out ? <Out row={r} /> : r.position === 1 ? (lap === 0 ? '' : 'Leader') : gapText(r.gap, r.lapsDown)}</td>
              <td className="c-int num">{r.out ? <Out row={r} /> : r.position === 1 ? '' : gapText(r.interval, r.intervalLapsDown)}</td>
              <td className={`c-last num${r.lastLapMark ? ` mark-${r.lastLapMark}` : ''}`}>
                {r.out ? <Out row={r} /> : r.pitting ? <span className="pit-tag">PIT</span> : lap === 0 ? '' : lapTime(r.lastLap)}
              </td>
              <td className="c-tyre">
                {c && r.tyre && (
                  <span className="tyre" title={`${c.label}${r.tyre.age !== null ? `, ${r.tyre.age} lap${r.tyre.age === 1 ? '' : 's'}` : ''}`}>
                    <i className={`tyre-dot stint-${r.tyre.compound.toLowerCase()}`} style={{ background: c.fill, color: c.text }}>
                      {c.letter}
                    </i>
                    <span className="num">{r.tyre.age ?? ''}</span>
                  </span>
                )}
              </td>
              <td className="c-pits num">{r.stops}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function gapText(seconds: number | null, lapsDown: number): string {
  if (lapsDown > 0) return `+${lapsDown} lap${lapsDown === 1 ? '' : 's'}`;
  return seconds === null ? '–' : `+${seconds.toFixed(seconds < 100 ? 1 : 0)}`;
}

function Out({ row }: { row: TowerRow }) {
  return <span className="out-tag">{row.out === 'DNS' ? 'DNS' : row.out === 'DSQ' ? 'DSQ' : `Out L${row.lapReached + 1}`}</span>;
}

function Change({ value }: { value: number | null }) {
  if (value === null || value === 0) return <span className="chg-flat">{value === 0 ? '–' : ''}</span>;
  return (
    <span className={value > 0 ? 'chg-up' : 'chg-down'} aria-label={`${value > 0 ? 'gained' : 'lost'} ${Math.abs(value)}`}>
      {value > 0 ? '▲' : '▼'}
      {Math.abs(value)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Race control feed

function FeedItem({
  event: e,
  current,
  onSelect,
  onLap,
}: {
  event: RaceEvent;
  current: boolean;
  onSelect: (drivers: number[]) => void;
  onLap: (lap: number) => void;
}) {
  const tone =
    e.kind === 'neutral' ? `flag-${e.flag?.toLowerCase()}` : e.kind === 'battle' ? (e.worked ? 'worked' : 'failed') : e.kind;
  return (
    <li className={`event ev-${tone}${current ? ' now' : ''}`}>
      <button
        type="button"
        onClick={() => {
          if (e.drivers.length > 0) onSelect(e.drivers);
          onLap(e.lap);
        }}
      >
        <span className="ev-lap num">{e.lap === 0 ? 'Grid' : `L${e.lap}`}</span>
        <i className="ev-mark" aria-hidden="true" />
        <span className="ev-text">
          {e.text}
          {e.time !== undefined && <span className="num ev-time"> {lapTime(e.time)}</span>}
        </span>
      </button>
    </li>
  );
}

const PlayIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
  </svg>
);

const PauseIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" fill="currentColor" />
  </svg>
);
