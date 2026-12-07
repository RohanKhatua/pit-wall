// The race as it stood at the end of any one lap: the timing tower, the flag,
// and everything race control would have announced so far. Pure, like race.ts:
// the replay scrubs through laps and asks this module what the screen showed.

import { describeBattle, type PitBattle } from './battles';
import { neutralisedAt, type Compound, type DriverRace, type NeutralKind, type RaceBundle } from './race';

export type Flag = 'GRID' | 'GREEN' | NeutralKind | 'CHEQUERED';

export interface TowerRow {
  driver: number;
  /** Running order at the end of the lap; null once the car is out. */
  position: number | null;
  /** Places gained since the grid (negative = lost); null without a grid slot. */
  change: number | null;
  /** The lap this row's figures are from: the current lap, or the car's last one. */
  lapReached: number;
  /** Seconds behind the leader at the line, when on the same lap. */
  gap: number | null;
  interval: number | null;
  /** Laps behind the leader / the car ahead (0 = same lap). */
  lapsDown: number;
  intervalLapsDown: number;
  lastLap: number | null;
  /** Purple: the quickest lap of the race so far. Green: the driver's own best. */
  lastLapMark: 'overall' | 'personal' | null;
  tyre: { compound: Compound; age: number | null } | null;
  stops: number;
  /** This lap was an in-lap. */
  pitting: boolean;
  /** Retired, did not start or was disqualified, as of this lap. */
  out: 'DNF' | 'DNS' | 'DSQ' | null;
}

/** Lap times below this share of the race's median are timing glitches, not laps. */
const GLITCH = 0.85;

export function lapTimeFloor(race: RaceBundle): number {
  const all = race.drivers.flatMap((d) => d.lapTimes.filter((t, lap): t is number => t !== null && lap > 0)).sort((a, b) => a - b);
  return all.length === 0 ? 0 : all[Math.floor(all.length / 2)]! * GLITCH;
}

const validLap = (t: number | null | undefined, floor: number): t is number => t != null && t >= floor;

/** The tower at the end of `lap` (0 = the grid). Running cars first, in order, then the cars that are out. */
export function towerAt(race: RaceBundle, lap: number, floor = lapTimeFloor(race)): TowerRow[] {
  lap = Math.max(0, Math.min(race.totalLaps, Math.round(lap)));
  const isOut = (d: DriverRace) =>
    d.status === 'DNS' || (lap > 0 && d.status !== 'FIN' && d.lapsCompleted < lap) || (d.status === 'DSQ' && lap >= race.totalLaps);

  const running = race.drivers.filter((d) => !isOut(d));
  const reached = (d: DriverRace) => Math.min(lap, d.lapsCompleted);
  if (lap === 0) {
    const slot = (d: DriverRace) => d.positions[0] ?? d.finish ?? 99;
    running.sort((a, b) => slot(a) - slot(b));
  } else {
    // Further round the track first; on the same lap, whoever crossed the line earlier.
    running.sort(
      (a, b) => reached(b) - reached(a) || (a.crossings[reached(a)] ?? Infinity) - (b.crossings[reached(b)] ?? Infinity),
    );
  }

  // Lap 1 is from a standing start, so bests count from lap 2.
  let overallBest = Infinity;
  if (lap > 0) for (const d of race.drivers) for (let l = 2; l <= reached(d); l++) if (validLap(d.lapTimes[l], floor)) overallBest = Math.min(overallBest, d.lapTimes[l]!);

  const leader = running[0];
  const rows: TowerRow[] = running.map((d, i) => {
    const r = reached(d);
    const ahead = running[i - 1];
    const grid = d.positions[0] ?? null;
    const behind = (other: DriverRace | undefined) => {
      if (!other || lap === 0 || other === d) return { gap: null, down: 0 };
      const t = d.crossings[r];
      if (t == null) return { gap: null, down: 0 };
      // How many laps `other` had finished when this car crossed the line.
      let otherLaps = 0;
      for (let l = 1; l <= other.lapsCompleted; l++) if ((other.crossings[l] ?? Infinity) <= t) otherLaps = l;
      const down = Math.max(0, otherLaps - r);
      const theirs = other.crossings[r];
      return { gap: down === 0 && theirs != null ? Math.max(0, t - theirs) : null, down };
    };
    const toLeader = behind(leader);
    const toAhead = behind(ahead);

    const last = lap > 0 ? (d.lapTimes[r] ?? null) : null;
    let personalBest = Infinity;
    for (let l = 2; l <= r; l++) if (validLap(d.lapTimes[l], floor)) personalBest = Math.min(personalBest, d.lapTimes[l]!);
    const lastLapMark = r < 2 || !validLap(last, floor) ? null : last === overallBest ? 'overall' : last === personalBest ? 'personal' : null;

    return {
      driver: d.number,
      position: i + 1,
      change: grid === null ? null : grid - (i + 1),
      lapReached: r,
      gap: toLeader.gap,
      interval: toAhead.gap,
      lapsDown: toLeader.down,
      intervalLapsDown: toAhead.down,
      lastLap: last,
      lastLapMark,
      tyre: tyreAt(d, r),
      stops: d.pits.filter((p) => p.tyreChange && p.lap <= r).length,
      pitting: lap > 0 && d.pits.some((p) => p.lap === lap),
      out: null,
    };
  });

  const out = race.drivers
    .filter(isOut)
    .sort((a, b) => b.lapsCompleted - a.lapsCompleted || (a.finish ?? 99) - (b.finish ?? 99))
    .map<TowerRow>((d) => ({
      driver: d.number,
      position: null,
      change: null,
      lapReached: d.lapsCompleted,
      gap: null,
      interval: null,
      lapsDown: 0,
      intervalLapsDown: 0,
      lastLap: null,
      lastLapMark: null,
      tyre: tyreAt(d, d.lapsCompleted),
      stops: d.pits.filter((p) => p.tyreChange).length,
      pitting: false,
      out: d.status === 'FIN' ? 'DNF' : d.status,
    }));

  return [...rows, ...out];
}

/** The tyre a car was on at the end of `lap`, and how many laps it had done. */
export function tyreAt(d: DriverRace, lap: number): TowerRow['tyre'] {
  const stint = d.stints.find((s) => lap >= s.lapStart && lap <= s.lapEnd) ?? (lap === 0 ? d.stints[0] : d.stints.findLast((s) => s.lapEnd <= lap));
  if (!stint) return null;
  const done = Math.max(0, Math.min(lap, stint.lapEnd) - stint.lapStart + 1);
  return { compound: stint.compound, age: stint.tyreAge === null ? (done > 0 ? done : null) : stint.tyreAge + done };
}

/** The flag that was out at the end of `lap`. */
export function flagAt(race: RaceBundle, lap: number): Flag {
  if (lap <= 0) return 'GRID';
  if (lap >= race.totalLaps) return 'CHEQUERED';
  return neutralisedAt(race, lap) ?? 'GREEN';
}

// ---------------------------------------------------------------------------
// Race control: what happened, lap by lap

export type EventKind = 'start' | 'lead' | 'pit' | 'neutral' | 'green' | 'out' | 'fastest' | 'battle' | 'finish';

export interface RaceEvent {
  lap: number;
  kind: EventKind;
  text: string;
  drivers: number[];
  /** Neutralisations carry their kind so the feed can colour them. */
  flag?: NeutralKind;
  /** Battle verdicts: did the car behind get through. */
  worked?: boolean;
  /** Fastest laps: the time, in seconds. */
  time?: number;
}

const COMPOUND_NAME: Record<Compound, string> = {
  SOFT: 'Soft',
  MEDIUM: 'Medium',
  HARD: 'Hard',
  INTERMEDIATE: 'Inter',
  WET: 'Wet',
  UNKNOWN: '?',
};

const NEUTRAL_NAME: Record<NeutralKind, string> = { SC: 'Safety car', VSC: 'Virtual safety car', RED: 'Red flag' };

/** Everything worth a line in the feed, oldest first. Within a lap: flags, then the order, then stops. */
export function raceEvents(race: RaceBundle, battles: PitBattle[] = []): RaceEvent[] {
  const events: RaceEvent[] = [];
  const code = (n: number) => race.drivers.find((d) => d.number === n)?.code ?? String(n);
  const floor = lapTimeFloor(race);
  const position = (d: DriverRace, lap: number) => d.positions[lap];

  const pole = race.drivers.find((d) => d.positions[0] === 1);
  if (pole) events.push({ lap: 0, kind: 'start', text: `${pole.code} starts from pole`, drivers: [pole.number] });
  for (const d of race.drivers.filter((d) => d.status === 'DNS')) {
    events.push({ lap: 0, kind: 'out', text: `${d.code} does not start`, drivers: [d.number] });
  }

  for (const n of race.neutralisations) {
    events.push({ lap: n.fromLap, kind: 'neutral', flag: n.kind, text: NEUTRAL_NAME[n.kind], drivers: [] });
    if (n.toLap < race.totalLaps) {
      const covered = race.neutralisations.some((m) => m !== n && m.fromLap <= n.toLap + 1 && m.toLap > n.toLap);
      if (!covered) events.push({ lap: n.toLap + 1, kind: 'green', text: 'Green flag: racing resumes', drivers: [] });
    }
  }

  let leader: number | null = pole?.number ?? null;
  let best = Infinity;
  for (let lap = 1; lap <= race.totalLaps; lap++) {
    const first = race.drivers.find((d) => position(d, lap) === 1);
    if (first && first.number !== leader) {
      const from = leader === null ? '' : ` from ${code(leader)}`;
      events.push({ lap, kind: 'lead', text: `${first.code} takes the lead${from}`, drivers: [first.number] });
      leader = first.number;
    }
    // A new fastest lap of the race. Lap 1 starts from the grid, so it never counts.
    if (lap > 1) {
      let record: { d: DriverRace; t: number } | null = null;
      for (const d of race.drivers) {
        const t = d.lapTimes[lap];
        if (validLap(t, floor) && t < best && (!record || t < record.t)) record = { d, t };
      }
      if (record) {
        best = record.t;
        if (lap > 2) events.push({ lap, kind: 'fastest', text: `${record.d.code} sets the fastest lap`, drivers: [record.d.number], time: record.t });
      }
    }
  }

  for (const d of race.drivers) {
    for (const p of d.pits) {
      const before = d.stints.find((s) => p.lap >= s.lapStart && p.lap <= s.lapEnd);
      const after = d.stints.find((s) => s.lapStart === p.lap + 1) ?? d.stints.find((s) => s.lapStart > p.lap);
      const where = position(d, p.lap - 1) ?? position(d, p.lap);
      const from = where ? ` from P${where}` : '';
      let text: string;
      if (!p.tyreChange) text = `${d.code} through the pit lane${from}`;
      else {
        const tyres = before && after ? `: ${COMPOUND_NAME[before.compound]} → ${COMPOUND_NAME[after.compound]}` : '';
        const stop = p.stopTime != null ? `, ${p.stopTime.toFixed(1)} s` : '';
        text = `${d.code} pits${from}${tyres}${stop}`;
      }
      events.push({ lap: p.lap, kind: 'pit', text, drivers: [d.number] });
    }
    if (d.status === 'DNF' || (d.status === 'DSQ' && d.lapsCompleted < race.totalLaps)) {
      const lap = Math.min(race.totalLaps, d.lapsCompleted + 1);
      const last = d.lapsCompleted > 0 ? position(d, d.lapsCompleted) : null;
      const text = last ? `${d.code} retires from P${last}` : `${d.code} retires on lap ${lap}`;
      events.push({ lap, kind: 'out', text, drivers: [d.number] });
    }
  }

  for (const b of battles) {
    events.push({
      lap: Math.min(race.totalLaps, b.afterLap),
      kind: 'battle',
      worked: b.worked,
      text: describeBattle(b, code),
      drivers: [b.attacker, b.defender],
    });
  }

  const winner = race.drivers.find((d) => d.finish === 1);
  if (race.totalLaps > 0) {
    events.push({
      lap: race.totalLaps,
      kind: 'finish',
      text: winner ? `Chequered flag: ${winner.code} wins` : 'Chequered flag',
      drivers: winner ? [winner.number] : [],
    });
  }
  for (const d of race.drivers.filter((d) => d.status === 'DSQ' && d.lapsCompleted >= race.totalLaps)) {
    events.push({ lap: race.totalLaps, kind: 'out', text: `${d.code} disqualified after the race`, drivers: [d.number] });
  }

  const order: EventKind[] = ['start', 'neutral', 'green', 'lead', 'out', 'pit', 'battle', 'fastest', 'finish'];
  return events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.lap - b.e.lap || order.indexOf(a.e.kind) - order.indexOf(b.e.kind) || a.i - b.i)
    .map(({ e }) => e);
}
