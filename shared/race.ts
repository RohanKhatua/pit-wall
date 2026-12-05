// Turns OpenF1's raw rows into one compact, lap-indexed picture of a race.
// Pure: no fetches, no clock. The Worker runs it once per race and caches the result.

import type { OpenF1Lap, OpenF1RaceControl, RawRace } from './openf1';

/** Bump when RaceBundle's shape or meaning changes, so cached copies are rebuilt. */
export const BUNDLE_VERSION = 4;

export type Compound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET' | 'UNKNOWN';
export type FinishStatus = 'FIN' | 'DNF' | 'DNS' | 'DSQ';

export interface Stint {
  compound: Compound;
  lapStart: number;
  lapEnd: number;
  /** Laps already on the tyre when the stint began (0 = new set). */
  tyreAge: number | null;
}

export interface PitStop {
  /** The in-lap: the lap on which the car entered the pit lane. */
  lap: number;
  /** Pit-lane entry to exit, seconds. */
  laneTime: number | null;
  /** Stationary time, seconds. */
  stopTime: number | null;
  /** False when the stint data shows no tyre change (a drive-through, say). */
  tyreChange: boolean;
}

export interface DriverRace {
  number: number;
  code: string;
  name: string;
  team: string;
  /** '#rrggbb', as OpenF1 gives it (not adjusted for contrast). */
  colour: string;
  finish: number | null;
  status: FinishStatus;
  lapsCompleted: number;
  /** '+12.345', '+1 LAP', or the winner's race time. */
  gap: string | null;
  /** Index = lap; [0] is the grid slot. null where unknown. */
  positions: (number | null)[];
  /** Index = lap; seconds from the start to crossing the line at the end of that lap. [0] = 0. */
  crossings: (number | null)[];
  /** Index = lap; [0] unused. */
  lapTimes: (number | null)[];
  stints: Stint[];
  pits: PitStop[];
}

export type NeutralKind = 'SC' | 'VSC' | 'RED';

export interface Neutralisation {
  kind: NeutralKind;
  fromLap: number;
  toLap: number;
}

export interface RaceBundle {
  version: number;
  sessionKey: number;
  meetingKey: number;
  year: number;
  name: string;
  location: string;
  countryCode: string | null;
  dateStart: string;
  dateEnd: string;
  totalLaps: number;
  /** In classification order. */
  drivers: DriverRace[];
  neutralisations: Neutralisation[];
  fastestLap: { driver: number; lap: number; time: number } | null;
  /** Data that was missing or patched, in plain words, for the page to show. */
  notes: string[];
}

const COMPOUNDS: Compound[] = ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'];

export function toCompound(value: string | null | undefined): Compound {
  const upper = (value ?? '').toUpperCase();
  if (upper === 'INTER') return 'INTERMEDIATE';
  return (COMPOUNDS as string[]).includes(upper) ? (upper as Compound) : 'UNKNOWN';
}

const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function buildRace(raw: RawRace): RaceBundle {
  const notes: string[] = [];
  const results = new Map(raw.session_result.map((r) => [r.driver_number, r]));

  // Every driver that shows up anywhere, so a missing /drivers row doesn't hide a car.
  const numbers = new Set<number>([
    ...raw.drivers.map((d) => d.driver_number),
    ...raw.session_result.map((r) => r.driver_number),
    ...raw.laps.map((l) => l.driver_number),
  ]);

  const resultLaps = raw.session_result.map((r) => num(r.number_of_laps) ?? 0);
  const maxLap = raw.laps.reduce((m, l) => Math.max(m, l.lap_number), 0);
  const totalLaps = Math.max(0, ...resultLaps) || maxLap;
  if (raw.laps.length === 0) notes.push('No lap timing for this race, so there is no lap chart or pit battle analysis.');
  if (raw.stints.length === 0) notes.push('No tyre stint data for this race.');
  if (raw.pit.length === 0 && raw.stints.length > 0) notes.push('No pit lane times for this race; stops are inferred from tyre changes.');
  else if (raw.pit.length === 0) notes.push('No pit lane data for this race.');
  if (raw.session_result.length === 0) notes.push('No official classification yet; order is from lap timing.');

  // Lap rows by driver, then by lap number.
  const lapsBy = new Map<number, Map<number, OpenF1Lap>>();
  for (const lap of raw.laps) {
    if (lap.lap_number < 1 || lap.lap_number > totalLaps + 1) continue;
    let m = lapsBy.get(lap.driver_number);
    if (!m) lapsBy.set(lap.driver_number, (m = new Map()));
    m.set(lap.lap_number, lap);
  }

  // The start: lap 1 begins at the same moment for everyone, so take the earliest.
  const lap1Starts = raw.laps.filter((l) => l.lap_number === 1).map((l) => ms(l.date_start)).filter((t) => t !== null);
  const startMs = lap1Starts.length > 0 ? Math.min(...lap1Starts) : ms(raw.session.date_start);

  const drivers: DriverRace[] = [...numbers].map((n) => {
    const info = raw.drivers.find((d) => d.driver_number === n);
    const result = results.get(n);
    const laps = lapsBy.get(n) ?? new Map<number, OpenF1Lap>();

    const crossings: (number | null)[] = [0];
    const lapTimes: (number | null)[] = [null];
    for (let lap = 1; lap <= totalLaps; lap++) {
      const row = laps.get(lap);
      const duration = num(row?.lap_duration);
      lapTimes.push(duration);
      crossings.push(startMs === null ? null : lineCrossing(laps, lap, startMs));
    }
    fillGaps(crossings);

    let lapsCompleted = num(result?.number_of_laps) ?? -1;
    if (lapsCompleted < 0) for (let lap = totalLaps; lap > 0; lap--) if (crossings[lap] != null) { lapsCompleted = lap; break; }
    lapsCompleted = Math.max(0, lapsCompleted);
    // A car is never on track past its classified laps (the slow-down lap after the flag, say).
    for (let lap = lapsCompleted + 1; lap <= totalLaps; lap++) crossings[lap] = null;

    const status: FinishStatus = result?.dsq ? 'DSQ' : result?.dns ? 'DNS' : result?.dnf ? 'DNF' : 'FIN';
    const code = info?.name_acronym ?? String(n);
    const colour = /^[0-9a-f]{6}$/i.test(info?.team_colour ?? '') ? `#${info!.team_colour!.toLowerCase()}` : '#6b6b6b';
    return {
      number: n,
      code,
      name: titleName(info?.full_name) ?? code,
      team: info?.team_name ?? 'Unknown team',
      colour,
      finish: num(result?.position),
      status,
      lapsCompleted,
      gap: formatGap(result),
      positions: [],
      crossings,
      lapTimes,
      stints: [],
      pits: [],
    };
  });

  // Positions: at the end of lap L, order the cars that completed lap L by when they did.
  const byNumber = new Map(drivers.map((d) => [d.number, d]));
  for (const d of drivers) d.positions = new Array(totalLaps + 1).fill(null);
  for (let lap = 1; lap <= totalLaps; lap++) {
    const crossed = drivers.filter((d) => d.crossings[lap] != null).sort((a, b) => a.crossings[lap]! - b.crossings[lap]!);
    crossed.forEach((d, i) => (d.positions[lap] = i + 1));
  }
  // The grid: the timing tower's order just before the start.
  if (startMs !== null) {
    const grid = new Map<number, number>();
    const sorted = [...raw.position].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    for (const p of sorted) if (Date.parse(p.date) <= startMs) grid.set(p.driver_number, p.position);
    for (const [n, pos] of grid) {
      const d = byNumber.get(n);
      if (d) d.positions[0] = pos;
    }
  }

  // Stints, in order, with open ends closed by the next stint or the car's last lap.
  for (const d of drivers) {
    const rows = raw.stints
      .filter((s) => s.driver_number === d.number && num(s.lap_start) !== null)
      .sort((a, b) => a.stint_number - b.stint_number);
    // Stints sometimes overlap (two rows for lap 1, say); each starts after the last one ended.
    let prevEnd = 0;
    d.stints = [];
    rows.forEach((s, i) => {
      const nextStart = num(rows[i + 1]?.lap_start);
      const lapStart = Math.max(1, s.lap_start!, prevEnd + 1);
      const fallbackEnd = nextStart !== null ? nextStart - 1 : Math.max(d.lapsCompleted, lapStart);
      const lapEnd = Math.min(totalLaps, num(s.lap_end) ?? fallbackEnd);
      if (lapEnd < lapStart) return;
      d.stints.push({ compound: toCompound(s.compound), lapStart, lapEnd, tyreAge: num(s.tyre_age_at_start) });
      prevEnd = lapEnd;
    });
  }

  // Pit stops. Duplicate rows for one lap keep the first; stops after the flag are dropped.
  for (const d of drivers) {
    const seen = new Set<number>();
    const stintStarts = new Set(d.stints.slice(1).map((s) => s.lapStart));
    d.pits = raw.pit
      .filter((p) => p.driver_number === d.number && p.lap_number >= 1 && p.lap_number < Math.max(d.lapsCompleted, 1) + 1)
      .sort((a, b) => a.lap_number - b.lap_number)
      .filter((p) => (seen.has(p.lap_number) ? false : (seen.add(p.lap_number), true)))
      .map((p) => ({
        lap: p.lap_number,
        laneTime: num(p.lane_duration) ?? num(p.pit_duration),
        stopTime: num(p.stop_duration),
        tyreChange:
          d.stints.length === 0 || stintStarts.has(p.lap_number + 1) || stintStarts.has(p.lap_number) || stintStarts.has(p.lap_number + 2),
      }));
    // Without pit rows at all, a new stint means a stop on the lap before it.
    if (raw.pit.length === 0) {
      d.pits = d.stints.slice(1).map((s) => ({ lap: s.lapStart - 1, laneTime: null, stopTime: null, tyreChange: true }));
    }
  }

  drivers.sort(classificationOrder);

  return {
    version: BUNDLE_VERSION,
    sessionKey: raw.session.session_key,
    meetingKey: raw.session.meeting_key,
    year: raw.session.year,
    name: raw.meeting?.meeting_name ?? `${raw.session.country_name ?? raw.session.location ?? 'Unknown'} Grand Prix`,
    location: raw.session.location ?? raw.session.circuit_short_name ?? '',
    countryCode: raw.session.country_code ?? null,
    dateStart: raw.session.date_start,
    dateEnd: raw.session.date_end,
    totalLaps,
    drivers,
    neutralisations: neutralisations(raw.race_control, raw.laps, totalLaps),
    fastestLap: fastestLap(drivers),
    notes,
  };
}

/** Timestamps that disagree by more than this are not the same line crossing. */
const AGREE_MS = 2000;

/**
 * Seconds from the start to the line crossing that ends `lap`. Two readings:
 * the next lap's start, and this lap's start plus its duration. OpenF1 usually
 * has both and they agree; when they don't, one timestamp is wrong (it happens),
 * so the one that agrees with a third reading (the lap after next's start minus
 * the next lap's duration) wins, or the duration-based one if there's no third.
 */
function lineCrossing(laps: Map<number, OpenF1Lap>, lap: number, startMs: number): number | null {
  const row = laps.get(lap);
  const nextRow = laps.get(lap + 1);
  const viaNext = ms(nextRow?.date_start);
  const own = ms(row?.date_start);
  const duration = num(row?.lap_duration);
  const viaOwn = own !== null && duration !== null ? own + duration * 1000 : null;
  let at = viaNext ?? viaOwn;
  if (viaNext !== null && viaOwn !== null && Math.abs(viaNext - viaOwn) > AGREE_MS) {
    const afterNext = ms(laps.get(lap + 2)?.date_start);
    const nextDuration = num(nextRow?.lap_duration);
    const third = afterNext !== null && nextDuration !== null ? afterNext - nextDuration * 1000 : null;
    at = third !== null && Math.abs(third - viaNext) <= AGREE_MS ? viaNext : viaOwn;
  }
  return at === null ? null : (at - startMs) / 1000;
}

/** Fills a missing crossing between two known ones by straight-line interpolation. */
function fillGaps(crossings: (number | null)[]): void {
  let last = 0;
  for (let i = 1; i < crossings.length; i++) {
    if (crossings[i] == null) continue;
    if (i - last > 1 && crossings[last] != null) {
      const a = crossings[last]!;
      const step = (crossings[i]! - a) / (i - last);
      for (let j = last + 1; j < i; j++) crossings[j] = a + step * (j - last);
    }
    last = i;
  }
}

function classificationOrder(a: DriverRace, b: DriverRace): number {
  if (a.finish !== null && b.finish !== null) return a.finish - b.finish;
  if (a.finish !== null) return -1;
  if (b.finish !== null) return 1;
  if (a.lapsCompleted !== b.lapsCompleted) return b.lapsCompleted - a.lapsCompleted;
  return (a.crossings[a.lapsCompleted] ?? Infinity) - (b.crossings[b.lapsCompleted] ?? Infinity);
}

function titleName(full: string | null | undefined): string | null {
  if (!full) return null;
  // OpenF1 writes surnames in capitals ("Lando NORRIS").
  return full
    .split(' ')
    .map((w) => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w))
    .join(' ');
}

export function formatRaceTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`;
}

function formatGap(result: RawRace['session_result'][number] | undefined): string | null {
  if (!result) return null;
  const gap = result.gap_to_leader;
  if (result.position === 1 && typeof result.duration === 'number') return formatRaceTime(result.duration);
  if (typeof gap === 'number') return gap === 0 ? null : `+${gap.toFixed(3)}`;
  if (typeof gap === 'string') return gap;
  return null;
}

/** The lap the race was on at a given moment: the highest lap any car had started. */
function lapAtFactory(laps: OpenF1Lap[]): (iso: string) => number | null {
  const firstStart = new Map<number, number>();
  for (const l of laps) {
    const t = ms(l.date_start);
    if (t === null) continue;
    const prev = firstStart.get(l.lap_number);
    if (prev === undefined || t < prev) firstStart.set(l.lap_number, t);
  }
  const starts = [...firstStart].sort((a, b) => a[0] - b[0]);
  return (iso) => {
    const t = ms(iso);
    if (t === null || starts.length === 0) return null;
    let lap: number | null = null;
    for (const [n, s] of starts) if (s <= t) lap = n;
    return lap;
  };
}

/** Safety car, virtual safety car and red flag periods, as inclusive lap ranges. */
export function neutralisations(rows: OpenF1RaceControl[], laps: OpenF1Lap[], totalLaps: number): Neutralisation[] {
  const lapAt = lapAtFactory(laps);
  const sorted = [...rows].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const lapOf = (r: OpenF1RaceControl) => num(r.lap_number) ?? lapAt(r.date) ?? 1;
  const out: Neutralisation[] = [];
  const open: Partial<Record<NeutralKind, number>> = {};

  let ended = false;
  const close = (kind: NeutralKind, lap: number) => {
    const from = open[kind];
    if (from === undefined) return;
    out.push({ kind, fromLap: from, toLap: Math.max(from, Math.min(lap, totalLaps || lap)) });
    delete open[kind];
  };

  for (const r of sorted) {
    if (ended) break;
    const msg = (r.message ?? '').toUpperCase();
    const lap = lapOf(r);
    const isVsc = msg.includes('VSC') || msg.includes('VIRTUAL SAFETY CAR');
    if (r.category === 'SafetyCar' || msg.includes('SAFETY CAR')) {
      if (isVsc && msg.includes('DEPLOYED')) open.VSC ??= lap;
      else if (isVsc && msg.includes('ENDING')) close('VSC', lap);
      else if (msg.includes('SAFETY CAR DEPLOYED')) {
        open.SC ??= lap;
        close('RED', lap);
      } else if (msg.includes('IN THIS LAP')) close('SC', lap);
    }
    const flag = (r.flag ?? '').toUpperCase();
    if (flag === 'RED' && (r.scope ?? 'Track') === 'Track') {
      // A red flag replaces whatever neutralisation came before it.
      close('SC', lap);
      close('VSC', lap);
      open.RED ??= lap;
    } else if ((flag === 'GREEN' || flag === 'CLEAR') && r.scope === 'Track') {
      close('RED', lap);
    } else if (flag === 'CHEQUERED') {
      for (const kind of ['SC', 'VSC', 'RED'] as const) close(kind, lap);
      ended = true;
    }
  }
  for (const kind of ['SC', 'VSC', 'RED'] as const) close(kind, totalLaps);
  return out.sort((a, b) => a.fromLap - b.fromLap || a.kind.localeCompare(b.kind));
}

/** The quickest lap, ignoring timing glitches far below the race's typical pace. */
function fastestLap(drivers: DriverRace[]): RaceBundle['fastestLap'] {
  const all = drivers.flatMap((d) => d.lapTimes.flatMap((t, lap) => (t !== null && lap > 0 ? [{ driver: d.number, lap, time: t }] : [])));
  if (all.length === 0) return null;
  const sorted = all.map((x) => x.time).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  let best: (typeof all)[number] | null = null;
  for (const x of all) if (x.time >= median * 0.85 && (!best || x.time < best.time)) best = x;
  return best;
}

/** The neutralisation covering a lap, if any (red flag first, then SC, then VSC). */
export function neutralisedAt(bundle: Pick<RaceBundle, 'neutralisations'>, lap: number): NeutralKind | null {
  const hits = bundle.neutralisations.filter((n) => lap >= n.fromLap && lap <= n.toLap).map((n) => n.kind);
  return (['RED', 'SC', 'VSC'] as const).find((k) => hits.includes(k)) ?? null;
}
