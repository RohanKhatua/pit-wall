import { useEffect, useState, type MouseEvent } from 'react';
import type { RaceBundle } from '../../shared/race';
import type { DriverStyle } from '../lib/colour';
import { lapTime } from '../lib/format';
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

const M = { top: 26, right: 46, bottom: 26, left: 46 };
const MIN_LAP_PX = 10;

/** Position of every car at the end of every lap; lap 0 is the grid. */
export function LapChart({ race, styles, lap: cursor, highlight, onHover, onToggle }: Props) {
  const [box, boxWidth] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ lap: number; driver: number } | null>(null);
  const laps = race.totalLaps;
  const field = Math.max(1, ...race.drivers.flatMap((d) => d.positions.filter((p): p is number => p != null)));
  const row = boxWidth < 600 ? 19 : 21;
  const lapPx = Math.max(MIN_LAP_PX, (boxWidth - M.left - M.right) / Math.max(laps, 1));
  const width = Math.round(M.left + M.right + lapPx * laps);
  const height = M.top + M.bottom + row * (field - 1);
  const x = (lap: number) => M.left + lap * lapPx;
  const y = (pos: number) => M.top + (pos - 1) * row;
  const lit = new Set(highlight);
  const anyLit = lit.size > 0;

  const paths = race.drivers.map((d) => {
    let path = '';
    let pen = false;
    d.positions.forEach((p, lap) => {
      if (p == null) return void (pen = false);
      path += `${pen ? 'L' : 'M'}${x(lap).toFixed(1)},${y(p).toFixed(1)}`;
      pen = true;
    });
    return { d, path };
  });

  const ticks: number[] = [];
  const every = lapPx < 14 ? 10 : 5;
  for (let lap = every; lap <= laps; lap += every) ticks.push(lap);

  // The car nearest the pointer: snap to the lap and position under it.
  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const lap = Math.round((e.clientX - rect.left - M.left) / lapPx);
    const pos = Math.round((e.clientY - rect.top - M.top) / row) + 1;
    if (lap < 0 || lap > laps || pos < 1 || pos > field) return null;
    const d = race.drivers.find((x) => x.positions[lap] === pos);
    return d ? { lap, driver: d.number } : null;
  };

  // On a narrow screen the chart scrolls; keep the replay's lap in view as it plays.
  useEffect(() => {
    const el = box.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const at = M.left + cursor * lapPx;
    if (at < el.scrollLeft + 24 || at > el.scrollLeft + el.clientWidth - 24) {
      el.scrollTo({ left: Math.max(0, at - el.clientWidth / 2), behavior: 'smooth' });
    }
  }, [cursor, lapPx, box]);

  const tipDriver = tip ? race.drivers.find((d) => d.number === tip.driver) : null;
  const ordered = [...paths].sort((a, b) => Number(lit.has(a.d.number)) - Number(lit.has(b.d.number)));

  return (
    <>
      <div className="chart-scroll" ref={box}>
        <svg
          className="lap-chart"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Lap chart: position of each driver on each of ${laps} laps`}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse') return;
            const hit = pick(e);
            setTip(hit);
            onHover(hit?.driver ?? null);
          }}
          onPointerLeave={() => {
            setTip(null);
            onHover(null);
          }}
          onClick={(e) => {
            const hit = pick(e);
            setTip(hit);
            if (hit) onToggle(hit.driver);
          }}
        >
          <NeutralBands race={race} x={(lap) => x(lap)} top={M.top - 16} bottom={height - M.bottom + 10} labelY={M.top - 18} />
          {Array.from({ length: field }, (_, i) => (
            <line key={i} className="grid" x1={M.left} x2={width - M.right} y1={y(i + 1)} y2={y(i + 1)} />
          ))}
          {ticks.map((lap) => (
            <g key={lap}>
              <line className="grid" x1={x(lap)} x2={x(lap)} y1={M.top - 6} y2={height - M.bottom + 6} />
              <text className="axis" x={x(lap)} y={height - 6} textAnchor="middle">
                {lap}
              </text>
            </g>
          ))}
          <text className="axis" x={x(0)} y={height - 6} textAnchor="middle">
            Grid
          </text>
          {ordered.map(({ d, path }) => {
            const style = styles.get(d.number)!;
            const on = lit.has(d.number);
            return (
              <g key={d.number} className={anyLit && !on ? 'dim' : on ? 'lit' : undefined}>
                <path
                  d={path}
                  fill="none"
                  stroke={style.colour}
                  strokeWidth={on ? 3 : 2}
                  strokeDasharray={style.dashed ? '5 3' : undefined}
                  strokeLinejoin="round"
                />
                {d.pits.map((p) => {
                  const pos = d.positions[p.lap];
                  return pos == null ? null : (
                    <circle
                      key={p.lap}
                      cx={x(p.lap)}
                      cy={y(pos)}
                      r={on ? 4.5 : 3.5}
                      fill="#fff"
                      stroke={style.colour}
                      strokeWidth={2}
                    />
                  );
                })}
              </g>
            );
          })}
          {race.drivers.map((d) => {
            const start = d.positions.findIndex((p) => p != null);
            const last = d.positions.findLastIndex((p) => p != null);
            if (start < 0) return null;
            const style = styles.get(d.number)!;
            const dim = anyLit && !lit.has(d.number) ? 'dim' : undefined;
            return (
              <g key={d.number} className={dim}>
                <text className="label" x={x(start) - 8} y={y(d.positions[start]!) + 4} textAnchor="end" fill={style.colour}>
                  {d.code}
                </text>
                <text className="label" x={x(last) + 8} y={y(d.positions[last]!) + 4} fill={style.colour}>
                  {d.code}
                  {d.status !== 'FIN' ? ' ×' : ''}
                </text>
              </g>
            );
          })}
          {cursor < laps && (
            <g className="replay-cursor" aria-hidden="true">
              <rect className="future" x={x(cursor)} y={0} width={width - x(cursor)} height={height} />
              <line className="cursor" x1={x(cursor)} x2={x(cursor)} y1={M.top - 16} y2={height - M.bottom + 8} />
            </g>
          )}
        </svg>
        {tip && tipDriver && (
          <div
            className="tooltip"
            style={{
              left: Math.min(x(tip.lap) + 12, width - 170),
              top: y(tipDriver.positions[tip.lap]!) + 14,
            }}
          >
            <strong>{tipDriver.code}</strong> P{tipDriver.positions[tip.lap]} · {tip.lap === 0 ? 'grid' : `lap ${tip.lap}`}
            {tip.lap > 0 && <span>{lapTime(tipDriver.lapTimes[tip.lap])}</span>}
            {tipDriver.pits.some((p) => p.lap === tip.lap) && <span>Pitted</span>}
          </div>
        )}
      </div>
      {width > boxWidth + 4 && <p className="scroll-hint">Swipe the chart sideways for every lap →</p>}
    </>
  );
}
