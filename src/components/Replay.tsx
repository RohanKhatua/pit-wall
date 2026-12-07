import { useEffect, useMemo, useState } from 'react';
import type { PitBattle } from '../../shared/battles';
import type { RaceBundle } from '../../shared/race';
import { flagAt, lapTimeFloor, raceEvents, towerAt, type Flag, type RaceEvent, type TowerRow } from '../../shared/timeline';
import type { DriverStyle } from '../lib/colour';
import { lapTime } from '../lib/format';
import { ColumnSwitch, Tower, type BoardRow, type Column } from './Tower';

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

const FLAG_LABEL: Record<Flag, string> = {
  GRID: 'Grid',
  GREEN: 'Green flag',
  SC: 'Safety car',
  VSC: 'Virtual safety car',
  RED: 'Red flag',
  CHEQUERED: 'Chequered flag',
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
  const board = useMemo(() => boardRows(race, rows, styles, lap), [race, rows, styles, lap]);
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
          <p className="lap-count">
            <span className="lap-word">{lap === 0 ? 'Grid' : 'Lap'}</span>
            <span className="lap-figure">
              {lap === 0 ? '0' : lap}
              <small>/{total}</small>
            </span>
          </p>
          <span className="flag-word">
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
          <ColumnSwitch column={column} onColumn={setColumn} />
          <Tower
            rows={board}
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
// Tower rows, in words

function boardRows(race: RaceBundle, rows: TowerRow[], styles: Map<number, DriverStyle>, lap: number): BoardRow[] {
  const byNumber = new Map(race.drivers.map((d) => [d.number, d]));
  return rows.map((r) => {
    const d = byNumber.get(r.driver)!;
    const leader = r.position === 1;
    return {
      driver: r.driver,
      position: r.position === null ? (r.out ?? '') : String(r.position),
      change: lap === 0 ? null : r.change,
      code: d.code,
      name: d.name,
      colour: styles.get(r.driver)?.colour ?? d.colour,
      gap: leader ? (lap === 0 ? '' : 'Leader') : lap === 0 ? '' : gapText(r.gap, r.lapsDown),
      interval: leader || lap === 0 ? '' : gapText(r.interval, r.intervalLapsDown),
      lastLap: lap === 0 ? '' : lapTime(r.lastLap),
      lastLapMark: r.lastLapMark,
      tyre: r.tyre,
      stops: r.stops,
      pitting: r.pitting,
      out: r.out === null ? null : r.out === 'DNF' ? `Out L${r.lapReached + 1}` : r.out,
    };
  });
}

function gapText(seconds: number | null, lapsDown: number): string {
  if (lapsDown > 0) return `+${lapsDown} lap${lapsDown === 1 ? '' : 's'}`;
  return seconds === null ? '–' : `+${seconds.toFixed(seconds < 100 ? 1 : 0)}`;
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
