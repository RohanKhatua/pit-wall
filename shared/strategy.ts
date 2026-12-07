// What the pit wall works out from the timing screen: where a car would rejoin
// if it stopped now (the "circle of doom"), the order once everyone has made the
// stops they still owe (net positions), and who is close enough to attack
// (striking distance). Pure: the replay and the live board each turn their own
// data into Runners, and this module does the rest.

import { neutralisedAt, type Compound, type NeutralKind, type RaceBundle } from './race';
import type { TowerRow } from './timeline';

/** One running car, as strategy sees it. */
export interface Runner {
  driver: number;
  position: number;
  /**
   * Seconds behind the leader on the road, lapped cars included: a car a lap
   * down and 3 s up the road from the leader is about one lap time minus 3 s
   * behind. Null when the timing doesn't say.
   */
  behind: number | null;
  /** `behind` at the end of the last few laps, oldest first, all on the current set of tyres. */
  trend: number[];
  compound: Compound | null;
  /** Every compound the car has raced on so far, this set included. */
  used: Compound[];
  /** In the pit lane right now: its gaps are about to jump. */
  pitting: boolean;
}

export type Neutral = NeutralKind | null;

export interface StrategyInput {
  runners: Runner[];
  /** Typical lap time now, seconds: the circumference of the circle. */
  lapTime: number;
  /** Time a green-flag stop costs against staying out, seconds. */
  pitLoss: number;
  neutral: Neutral;
  lap: number;
  totalLaps: number;
}

/** Where a car would come out if it boxed this lap. */
export interface Rejoin {
  driver: number;
  /** Seconds behind the leader once out of the pits. */
  behind: number;
  position: number;
  /** The car it would come out behind, and by how much. */
  ahead: { driver: number; by: number } | null;
  /** The car it would come out in front of, and by how much. */
  after: { driver: number; by: number } | null;
  /** Comes out where it went in: the car behind is further back than a stop costs. */
  free: boolean;
}

export interface NetRow {
  driver: number;
  position: number;
  net: number;
  /** Stops it still has to make by the rules (0 or 1). */
  owes: number;
}

export interface Fight {
  attacker: number;
  defender: number;
  /** Seconds between them on the road. */
  gap: number;
  /** Seconds a lap the attacker is gaining (negative: dropping back); null without a few laps to go on. */
  closing: number | null;
  /** Laps until the attacker is within a second, at this rate; 0 when it already is. */
  laps: number | null;
}

export interface Strategy {
  /** What a stop costs now: less behind a safety car, when the field is slow too. */
  pitLoss: number;
  rejoins: Map<number, Rejoin>;
  net: NetRow[];
  fights: Fight[];
}

/** A stop under a safety car or VSC costs roughly this share of a green-flag one. */
export const NEUTRAL_FACTOR: Record<NeutralKind, number> = {
  SC: 0.5,
  VSC: 0.6,
  RED: 0,
};
/** When a race gives nothing to measure, a typical stop costs about this much. */
export const DEFAULT_PIT_LOSS = 22;
/** Close enough to attack: within a second. */
export const STRIKE = 1;
/** Further back than this, a car isn't in a fight yet. */
const CHASE = 5;

const DRY = new Set<Compound>(['SOFT', 'MEDIUM', 'HARD']);

/** Stops a car still owes: in a dry race, everyone must use two dry compounds. */
export function stopsOwed(r: Runner, wetRace: boolean): number {
  if (wetRace) return 0;
  return new Set(r.used.filter((c) => DRY.has(c))).size >= 2 ? 0 : 1;
}

export function strategyAt(input: StrategyInput): Strategy {
  const pitLoss = input.neutral ? input.pitLoss * NEUTRAL_FACTOR[input.neutral] : input.pitLoss;
  const timed = input.runners
    .filter((r): r is Runner & { behind: number } => r.behind !== null)
    .sort((a, b) => a.behind - b.behind);

  const rejoins = new Map<number, Rejoin>();
  for (const r of timed) {
    const behind = r.behind + pitLoss;
    const others = timed.filter((o) => o !== r);
    const ahead = others.findLast((o) => o.behind <= behind);
    const after = others.find((o) => o.behind > behind);
    const position = others.filter((o) => o.behind <= behind).length + 1;
    rejoins.set(r.driver, {
      driver: r.driver,
      behind,
      position,
      ahead: ahead ? { driver: ahead.driver, by: behind - ahead.behind } : null,
      after: after ? { driver: after.driver, by: after.behind - behind } : null,
      free: position <= r.position,
    });
  }

  const wetRace = input.runners.some((r) => r.used.some((c) => c === 'INTERMEDIATE' || c === 'WET'));
  const net = timed
    .map((r) => ({ r, owes: stopsOwed(r, wetRace) }))
    .map(({ r, owes }) => ({
      r,
      owes,
      projected: r.behind + owes * input.pitLoss,
    }))
    .sort((a, b) => a.projected - b.projected)
    .map<NetRow>(({ r, owes }, i) => ({
      driver: r.driver,
      position: r.position,
      net: i + 1,
      owes,
    }));

  const fights: Fight[] = [];
  if (!input.neutral) {
    const lapsLeft = input.totalLaps - input.lap;
    for (let i = 1; i < timed.length; i++) {
      const defender = timed[i - 1]!;
      const attacker = timed[i]!;
      if (attacker.pitting || defender.pitting) continue;
      const gap = attacker.behind - defender.behind;
      // A lapped car "behind" the leader on the road isn't fighting it.
      if (gap > CHASE || gap > input.lapTime / 2) continue;
      const closing = closingRate(attacker.trend, defender.trend);
      const laps = gap <= STRIKE ? 0 : closing !== null && closing > 0.05 ? Math.ceil((gap - STRIKE) / closing) : null;
      if (laps === null || laps > lapsLeft) continue;
      fights.push({
        attacker: attacker.driver,
        defender: defender.driver,
        gap,
        closing,
        laps,
      });
    }
  }

  return { pitLoss, rejoins, net, fights };
}

/** How fast the gap between two cars is shrinking, seconds a lap, over the laps both trends cover. */
function closingRate(attacker: number[], defender: number[]): number | null {
  const n = Math.min(attacker.length, defender.length);
  if (n < 3) return null;
  const a = attacker.slice(-n);
  const d = defender.slice(-n);
  const gapThen = a[0]! - d[0]!;
  const gapNow = a[n - 1]! - d[n - 1]!;
  return (gapThen - gapNow) / (n - 1);
}

/** Where on the circle a time behind the leader sits: 0 at the top, going clockwise, as a fraction of a lap. */
export function aroundLap(behind: number, lapTime: number): number {
  if (lapTime <= 0) return 0;
  const f = (behind % lapTime) / lapTime;
  return f < 0 ? f + 1 : f;
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

// ---------------------------------------------------------------------------
// From a finished race (the replay)

/**
 * What a green-flag stop cost in this race: for each tyre stop, the in-lap and
 * out-lap against the same car's laps either side. The median, so one slow stop
 * or a puncture doesn't move it. Null when there's nothing clean to measure.
 */
export function pitLossOf(race: RaceBundle): number | null {
  const losses: number[] = [];
  for (const d of race.drivers) {
    const pitLaps = new Set(d.pits.flatMap((p) => [p.lap, p.lap + 1]));
    for (const p of d.pits) {
      if (!p.tyreChange || p.lap < 2) continue;
      if (neutralisedAt(race, p.lap) || neutralisedAt(race, p.lap + 1)) continue;
      const inLap = d.lapTimes[p.lap];
      const outLap = d.lapTimes[p.lap + 1];
      if (inLap == null || outLap == null) continue;
      const around = [p.lap - 3, p.lap - 2, p.lap - 1, p.lap + 2, p.lap + 3, p.lap + 4]
        .filter((l) => l >= 2 && !pitLaps.has(l) && !neutralisedAt(race, l))
        .map((l) => d.lapTimes[l])
        .filter((t): t is number => t != null);
      const ref = median(around);
      if (ref === null || around.length < 3) continue;
      const loss = inLap + outLap - 2 * ref;
      if (loss > 8 && loss < 45) losses.push(loss);
    }
  }
  return median(losses);
}

/** How many laps of trend the replay looks back over. */
const TREND = 4;

/** The replay's tower at `lap`, as Runners. */
export function replayRunners(race: RaceBundle, rows: TowerRow[], lap: number): Runner[] {
  const byNumber = new Map(race.drivers.map((d) => [d.number, d]));
  // The leader's crossing of each lap: time behind is measured at the same point on track.
  const lead = (l: number) => {
    let best = Infinity;
    for (const d of race.drivers) {
      const t = d.crossings[l];
      if (t != null && t < best) best = t;
    }
    return best === Infinity ? null : best;
  };
  const behindAt = (n: number, l: number) => {
    const t = byNumber.get(n)?.crossings[l];
    const first = lead(l);
    return t == null || first === null ? null : t - first;
  };
  return rows
    .filter((r): r is TowerRow & { position: number } => r.position !== null && r.out === null)
    .map((r) => {
      const d = byNumber.get(r.driver)!;
      const reached = r.lapReached;
      const lastStop = d.pits.filter((p) => p.lap <= reached).at(-1)?.lap ?? 0;
      const trend: number[] = [];
      for (let l = Math.max(lastStop + 2, reached - TREND + 1, 1); l <= reached; l++) {
        const b = behindAt(d.number, l);
        if (b !== null) trend.push(b);
      }
      const used = [...new Set(d.stints.filter((s) => s.lapStart <= Math.max(reached, 1)).map((s) => s.compound))];
      return {
        driver: d.number,
        position: r.position,
        behind: lap === 0 ? null : behindAt(d.number, reached),
        trend,
        compound: r.tyre?.compound ?? null,
        used,
        pitting: r.pitting,
      };
    });
}

/** The race's typical lap at `lap`: the median of the running cars' last laps. */
export function replayLapTime(rows: TowerRow[]): number | null {
  const times = rows.filter((r) => r.position !== null && !r.pitting && r.lastLap !== null).map((r) => r.lastLap!);
  return median(times);
}

// ---------------------------------------------------------------------------
// From the live feed

/** "1:28.575" → 88.575; "+8.790" → 8.79; anything else → null. */
export function seconds(text: string): number | null {
  const m = /^\+?(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(text.trim());
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

/** The few fields of a live timing row that strategy needs. */
export interface LiveTimingRow {
  number: number;
  position: number | null;
  gap: string;
  interval: string;
  lastLap: string;
  tyre: { compound: Compound } | null;
  used: Compound[];
  stops: number;
  inPit: boolean;
  laps: number | null;
  out: unknown;
}

/** Time behind the leader for each running car: the feed's gap when it gives seconds, else the intervals added up. */
export function liveBehind(rows: LiveTimingRow[]): Map<number, number | null> {
  const running = rows.filter((r) => r.out === null && r.position !== null).sort((a, b) => a.position! - b.position!);
  const out = new Map<number, number | null>();
  let prev: number | null = null;
  running.forEach((r, i) => {
    let b: number | null;
    if (i === 0) b = 0;
    else {
      const gap = seconds(r.gap);
      const interval = seconds(r.interval);
      b = gap ?? (prev !== null && interval !== null ? prev + interval : null);
    }
    out.set(r.number, b);
    prev = b;
  });
  return out;
}

export function liveLapTime(rows: LiveTimingRow[]): number | null {
  return median(
    rows
      .filter((r) => r.out === null && !r.inPit)
      .map((r) => seconds(r.lastLap))
      .filter((t): t is number => t !== null && t > 30),
  );
}

/** Each car's time behind at the end of its recent laps, kept by the page as the feed goes by. */
export type LiveHistory = Map<number, { lap: number; behind: number; stops: number }[]>;

/** Notes where every car stands at the end of the laps it has done; keeps the last few. */
export function recordHistory(history: LiveHistory, rows: LiveTimingRow[]): void {
  const behind = liveBehind(rows);
  for (const r of rows) {
    const b = behind.get(r.number);
    if (b == null || r.laps === null || r.inPit) continue;
    const list = history.get(r.number) ?? [];
    const last = list.at(-1);
    if (last && last.lap === r.laps) last.behind = b;
    else list.push({ lap: r.laps, behind: b, stops: r.stops });
    while (list.length > TREND) list.shift();
    history.set(r.number, list);
  }
}

export function liveRunners(rows: LiveTimingRow[], history: LiveHistory): Runner[] {
  const behind = liveBehind(rows);
  return rows
    .filter((r): r is LiveTimingRow & { position: number } => r.out === null && r.position !== null)
    .map((r) => {
      // Only laps on these tyres, one after another, count towards the trend.
      const recent = (history.get(r.number) ?? []).filter((h) => h.stops === r.stops);
      const trend: number[] = [];
      for (let i = recent.length - 1; i >= 0; i--) {
        if (i < recent.length - 1 && recent[i]!.lap !== recent[i + 1]!.lap - 1) break;
        trend.unshift(recent[i]!.behind);
      }
      return {
        driver: r.number,
        position: r.position,
        behind: behind.get(r.number) ?? null,
        trend,
        compound: r.tyre?.compound ?? null,
        used: r.used,
        pitting: r.inPit,
      };
    });
}
