import { useState } from 'react';
import type { DriverRace, RaceBundle, Stint } from '../../shared/race';
import { COMPOUND, type DriverStyle } from '../lib/colour';
import { secs } from '../lib/format';
import { useWidth } from '../lib/useWidth';
import { NeutralBands } from './NeutralBands';

interface Props {
  race: RaceBundle;
  styles: Map<number, DriverStyle>;
  /** The replay's lap: laps after it are faded and a cursor marks it. */
  lap: number;
  highlight: number[];
  onHover: (driver: number | null) => void;
  onToggle: (driver: number) => void;
}

const ROW = 24;
const BAR = 14;
const TOP = 22;
const BOTTOM = 24;

/** One row per car in finishing order: each stint a bar coloured by compound. */
export function Strategy({ race, styles, lap: cursor, highlight, onHover, onToggle }: Props) {
  const [box, boxWidth] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ driver: DriverRace; stint: Stint; y: number } | null>(null);
  const narrow = boxWidth < 600;
  const left = narrow ? 64 : 92;
  // Stationary times sit in a right-hand column when there's room for them.
  const right = narrow ? 8 : 132;
  const laps = Math.max(race.totalLaps, 1);
  const width = Math.max(boxWidth, 320);
  const lapPx = (width - left - right) / laps;
  const x = (lap: number) => left + lap * lapPx;
  const drivers = race.drivers.filter((d) => d.stints.length > 0);
  const height = TOP + BOTTOM + ROW * drivers.length;
  const lit = new Set(highlight);
  const anyLit = lit.size > 0;

  const ticks: number[] = [];
  const every = laps > 40 && narrow ? 20 : 10;
  for (let lap = every; lap < laps; lap += every) ticks.push(lap);
  ticks.push(laps);

  if (drivers.length === 0) return <p className="empty">No tyre data for this race.</p>;

  return (
    <div className="chart-box" ref={box}>
      <svg
        className="strategy"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Tyre strategy: each car's stints by compound, in finishing order"
        onPointerLeave={() => {
          setTip(null);
          onHover(null);
        }}
      >
        <NeutralBands race={race} x={x} top={TOP - 14} bottom={height - BOTTOM + 4} labelY={TOP - 16} />
        {ticks.map((lap) => (
          <g key={lap}>
            <line className="grid" x1={x(lap)} x2={x(lap)} y1={TOP - 4} y2={height - BOTTOM + 4} />
            <text className="axis" x={x(lap)} y={height - 6} textAnchor="middle">
              {lap}
            </text>
          </g>
        ))}
        {!narrow && (
          <text className="axis axis-head" x={width - right + 12} y={TOP - 8}>
            Stationary
          </text>
        )}
        {drivers.map((d, i) => {
          const y = TOP + i * ROW;
          const cy = y + ROW / 2;
          const style = styles.get(d.number)!;
          const on = lit.has(d.number);
          const stops = d.pits.filter((p) => p.tyreChange);
          return (
            <g
              key={d.number}
              className={`strategy-row${anyLit && !on ? ' dim' : ''}${on ? ' lit' : ''}`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(d.number)}
              onClick={() => onToggle(d.number)}
            >
              <rect className="row-hit" x={0} y={y} width={width} height={ROW} />
              <text className="pos" x={narrow ? 18 : 22} y={cy + 4} textAnchor="end">
                {d.finish ?? d.status}
              </text>
              <rect x={narrow ? 24 : 30} y={cy - 6} width={3} height={12} fill={style.colour} />
              <text className="label" x={narrow ? 31 : 38} y={cy + 4}>
                {d.code}
              </text>
              {d.stints.map((s) => {
                const c = COMPOUND[s.compound];
                const x0 = x(s.lapStart - 1) + 0.5;
                const w = Math.max(1, x(s.lapEnd) - x(s.lapStart - 1) - 1);
                const laps = s.lapEnd - s.lapStart + 1;
                const label = w > 34 ? `${c.letter} ${laps}` : w > 14 ? c.letter : '';
                return (
                  <g
                    key={s.lapStart}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setTip({ driver: d, stint: s, y: cy })}
                    onClick={() => setTip({ driver: d, stint: s, y: cy })}
                  >
                    <rect
                      className={`stint stint-${s.compound.toLowerCase()}`}
                      x={x0}
                      y={cy - BAR / 2}
                      width={w}
                      height={BAR}
                      rx={2}
                      fill={c.fill}
                    />
                    {s.tyreAge !== null && s.tyreAge > 0 && w > 8 && (
                      <title>{`${c.label}, ${s.tyreAge} laps old at the start`}</title>
                    )}
                    {label && (
                      <text className="stint-label" x={x0 + 4} y={cy + 4} fill={c.text}>
                        {label}
                      </text>
                    )}
                  </g>
                );
              })}
              {d.lapsCompleted < race.totalLaps && d.status !== 'FIN' && (
                <text className="retired" x={x(d.lapsCompleted) + 4} y={cy + 4}>
                  {d.status}
                </text>
              )}
              {!narrow && (
                <text className="stops num" x={width - right + 12} y={cy + 4}>
                  {stops.length === 0 ? '–' : stops.map((p) => (p.stopTime == null ? '–' : p.stopTime.toFixed(1))).join('  ')}
                </text>
              )}
            </g>
          );
        })}
        {cursor < race.totalLaps && (
          <g className="replay-cursor" aria-hidden="true">
            <rect className="future" x={x(cursor)} y={TOP - 14} width={width - right - x(cursor)} height={height - TOP - BOTTOM + 18} />
            <line className="cursor" x1={x(cursor)} x2={x(cursor)} y1={TOP - 14} y2={height - BOTTOM + 4} />
          </g>
        )}
      </svg>
      {tip && (
        <div className="tooltip" style={{ left: Math.min(x(tip.stint.lapStart - 1), width - 190), top: tip.y + 12 }}>
          <strong>{tip.driver.code}</strong> {COMPOUND[tip.stint.compound].label}
          <span>
            Laps {tip.stint.lapStart}–{tip.stint.lapEnd} ({tip.stint.lapEnd - tip.stint.lapStart + 1})
            {tip.stint.tyreAge ? `, ${tip.stint.tyreAge} laps old` : tip.stint.tyreAge === 0 ? ', new set' : ''}
          </span>
          {(() => {
            const stop = tip.driver.pits.find((p) => p.lap === tip.stint.lapEnd);
            return stop ? (
              <span>
                Boxed lap {stop.lap}: {secs(stop.stopTime)} stationary, {secs(stop.laneTime)} in the lane
              </span>
            ) : null;
          })()}
        </div>
      )}
    </div>
  );
}
