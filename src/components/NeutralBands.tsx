import type { NeutralKind, RaceBundle } from '../../shared/race';

const LABEL: Record<NeutralKind, string> = { SC: 'SC', VSC: 'VSC', RED: 'RED' };

interface Props {
  race: RaceBundle;
  /** x of the line crossing at the end of `lap` (lap 0 = the start). */
  x: (lap: number) => number;
  top: number;
  bottom: number;
  /** Where to write SC / VSC / RED; omit for no labels. */
  labelY?: number;
}

/** Shaded lap ranges for safety cars, VSCs and red flags. */
export function NeutralBands({ race, x, top, bottom, labelY }: Props) {
  return (
    <g className="bands" aria-hidden="true">
      {race.neutralisations.map((n) => {
        const x0 = x(n.fromLap - 1);
        const x1 = x(n.toLap);
        return (
          <g key={`${n.kind}-${n.fromLap}`} className={`band band-${n.kind.toLowerCase()}`}>
            <rect x={x0} y={top} width={Math.max(2, x1 - x0)} height={bottom - top} />
            {labelY !== undefined && (
              <text x={x0 + 3} y={labelY + 9}>
                {LABEL[n.kind]}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
