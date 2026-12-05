// The undercut / overcut detector. Pure: give it a RaceBundle, get back every
// pit-stop battle between two cars that were running close together.
//
// How it decides, for two cars A and B:
//   1. Each made a tyre stop, a few laps apart (1..maxLapGap). Same-lap stops
//      aren't a battle of strategy, so they're skipped.
//   2. "Before" is the line crossing at the end of the lap before the first stop.
//      There they had to be within maxPositionGap places and maxTimeGap seconds,
//      on the same lap. The car behind is the attacker.
//   3. "After" is the line crossing at the end of the second car's out-lap, when
//      both have stopped. Neither may stop again in between.
//   4. If the attacker pitted first it's an undercut, otherwise an overcut. It
//      worked if the attacker crossed the line ahead "after".
//   5. Time gained = the attacker's gap to the defender before minus after,
//      both measured at the line, so it includes in-laps, stops and out-laps.

import { neutralisedAt, type DriverRace, type NeutralKind, type PitStop, type RaceBundle } from './race';

export type BattleKind = 'undercut' | 'overcut';

export interface PitBattle {
  kind: BattleKind;
  worked: boolean;
  /** The car that was behind before the stops. */
  attacker: number;
  defender: number;
  attackerStop: PitStop;
  defenderStop: PitStop;
  /** End of the lap before the first stop. */
  beforeLap: number;
  /** End of the second stopper's out-lap. */
  afterLap: number;
  positionsBefore: { attacker: number; defender: number };
  positionsAfter: { attacker: number; defender: number };
  /** Attacker's time behind the defender at the line (negative = ahead). */
  gapBefore: number;
  gapAfter: number;
  /** Seconds the attacker gained on the defender through the stops. */
  gain: number;
  /** A safety car, VSC or red flag during the stops makes them cheap; flagged, not hidden. */
  neutralised: NeutralKind | null;
}

export interface DetectOptions {
  maxLapGap: number;
  maxPositionGap: number;
  maxTimeGap: number;
}

export const DEFAULT_OPTIONS: DetectOptions = { maxLapGap: 3, maxPositionGap: 2, maxTimeGap: 5 };

export function detectBattles(race: RaceBundle, options: Partial<DetectOptions> = {}): PitBattle[] {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const battles: PitBattle[] = [];
  const drivers = race.drivers.filter((d) => d.pits.length > 0);

  for (const a of drivers) {
    for (const b of drivers) {
      if (a === b) continue;
      for (const first of a.pits) {
        if (!first.tyreChange) continue;
        for (const second of b.pits) {
          if (!second.tyreChange) continue;
          const lapGap = second.lap - first.lap;
          if (lapGap < 1 || lapGap > opts.maxLapGap) continue;
          const battle = judge(race, a, first, b, second, opts);
          if (battle) battles.push(battle);
        }
      }
    }
  }
  return battles.sort(
    (x, y) =>
      Math.min(x.attackerStop.lap, x.defenderStop.lap) - Math.min(y.attackerStop.lap, y.defenderStop.lap) ||
      x.positionsBefore.defender - y.positionsBefore.defender,
  );
}

/** `first` pitted on `firstStop.lap`, `second` on a later lap. */
function judge(
  race: RaceBundle,
  first: DriverRace,
  firstStop: PitStop,
  second: DriverRace,
  secondStop: PitStop,
  opts: DetectOptions,
): PitBattle | null {
  const beforeLap = firstStop.lap - 1;
  const afterLap = secondStop.lap + 1;
  if (beforeLap < 1 || afterLap > race.totalLaps) return null;

  // No other visit to the pits by either car inside the window.
  const otherStop = (d: DriverRace, own: PitStop) =>
    d.pits.some((p) => p !== own && p.lap >= beforeLap && p.lap <= afterLap);
  if (otherStop(first, firstStop) || otherStop(second, secondStop)) return null;

  const t = (d: DriverRace, lap: number) => d.crossings[lap] ?? null;
  const p = (d: DriverRace, lap: number) => d.positions[lap] ?? null;
  const [f0, s0, f1, s1] = [t(first, beforeLap), t(second, beforeLap), t(first, afterLap), t(second, afterLap)];
  const [fp0, sp0, fp1, sp1] = [p(first, beforeLap), p(second, beforeLap), p(first, afterLap), p(second, afterLap)];
  if (f0 === null || s0 === null || f1 === null || s1 === null) return null;
  if (fp0 === null || sp0 === null || fp1 === null || sp1 === null) return null;

  const firstGapBefore = f0 - s0; // > 0: the first stopper was behind
  if (Math.abs(fp0 - sp0) > opts.maxPositionGap || Math.abs(firstGapBefore) > opts.maxTimeGap) return null;

  const firstWasBehind = firstGapBefore > 0;
  const [attacker, defender] = firstWasBehind ? [first, second] : [second, first];
  const [attackerStop, defenderStop] = firstWasBehind ? [firstStop, secondStop] : [secondStop, firstStop];
  const sign = firstWasBehind ? 1 : -1;
  const gapBefore = round3(sign * firstGapBefore);
  const gapAfter = round3(sign * (f1 - s1));

  const kinds = new Set<NeutralKind>();
  for (let lap = firstStop.lap; lap <= secondStop.lap; lap++) {
    const kind = neutralisedAt(race, lap);
    if (kind) kinds.add(kind);
  }
  const neutralised = (['RED', 'SC', 'VSC'] as const).find((k) => kinds.has(k)) ?? null;

  return {
    kind: firstWasBehind ? 'undercut' : 'overcut',
    worked: gapAfter < 0,
    attacker: attacker.number,
    defender: defender.number,
    attackerStop,
    defenderStop,
    beforeLap,
    afterLap,
    positionsBefore: firstWasBehind ? { attacker: fp0, defender: sp0 } : { attacker: sp0, defender: fp0 },
    positionsAfter: firstWasBehind ? { attacker: fp1, defender: sp1 } : { attacker: sp1, defender: fp1 },
    gapBefore,
    gapAfter,
    gain: round3(gapBefore - gapAfter),
    neutralised,
  };
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** "Undercut worked: NOR jumped PIA (lap 18 vs 20)" */
export function describeBattle(battle: PitBattle, code: (driver: number) => string): string {
  const kind = battle.kind === 'undercut' ? 'Undercut' : 'Overcut';
  const who = code(battle.attacker);
  const whom = code(battle.defender);
  const verb = battle.worked ? `worked: ${who} jumped ${whom}` : `failed: ${who} stayed behind ${whom}`;
  return `${kind} ${verb} (lap ${battle.attackerStop.lap} vs ${battle.defenderStop.lap})`;
}
