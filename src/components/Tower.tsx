import { useLayoutEffect, useRef } from 'react';
import type { Compound } from '../../shared/race';
import { COMPOUND } from '../lib/colour';

/** One line of a timing tower, already in words. The replay and the live board both make these. */
export interface BoardRow {
  driver: number;
  /** "4", or "DNF" / "OUT" for a car that's out. */
  position: string;
  /** Places gained since the grid; null to leave blank. */
  change: number | null;
  code: string;
  name: string;
  colour: string;
  gap: string;
  interval: string;
  lastLap: string;
  lastLapMark: 'overall' | 'personal' | null;
  tyre: { compound: Compound; age: number | null } | null;
  stops: number | null;
  pitting: boolean;
  /** Shown in the timing columns instead of times: "Out L23", "DNS". */
  out: string | null;
}

export type Column = 'gap' | 'interval' | 'last';

interface Props {
  rows: BoardRow[];
  column: Column;
  lit: Set<number>;
  animateMs: number;
  onHover?: (driver: number | null) => void;
  onToggle?: (driver: number) => void;
}

export function Tower({ rows, column, lit, animateMs, onHover, onToggle }: Props) {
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
            Interval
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
      <tbody ref={body} onPointerLeave={() => onHover?.(null)}>
        {rows.map((r) => {
          const on = lit.has(r.driver);
          const c = r.tyre ? COMPOUND[r.tyre.compound] : null;
          const out = r.out ? <span className="out-tag">{r.out}</span> : null;
          return (
            <tr
              key={r.driver}
              data-key={r.driver}
              className={`${on ? 'lit' : ''}${r.out ? ' out' : ''}${r.pitting ? ' pitting' : ''}`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && onHover?.(r.driver)}
              onClick={() => onToggle?.(r.driver)}
              aria-selected={on}
            >
              <td className="c-pos num">{r.position}</td>
              <td className="c-chg num">
                <Change value={r.change} />
              </td>
              <td className="c-drv">
                <span className="drv">
                  <i className="tick" style={{ background: r.colour }} />
                  <strong>{r.code}</strong>
                  <span className="drv-name">{r.name}</span>
                </span>
              </td>
              <td className="c-gap num">{out ?? r.gap}</td>
              <td className="c-int num">{out ?? r.interval}</td>
              <td className={`c-last num${r.lastLapMark ? ` mark-${r.lastLapMark}` : ''}`}>
                {out ?? (r.pitting ? <span className="pit-tag">PIT</span> : r.lastLap)}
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
              <td className="c-pits num">{r.stops ?? ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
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

/** Gap / Interval / Last lap: which timing column a phone shows. Hidden on wider screens by CSS. */
export function ColumnSwitch({ column, onColumn }: { column: Column; onColumn: (c: Column) => void }) {
  return (
    <div className="tower-cols segmented" role="group" aria-label="Timing column">
      {(
        [
          ['gap', 'Gap'],
          ['interval', 'Interval'],
          ['last', 'Last lap'],
        ] as const
      ).map(([c, label]) => (
        <button key={c} type="button" aria-pressed={column === c} onClick={() => onColumn(c)}>
          {label}
        </button>
      ))}
    </div>
  );
}
