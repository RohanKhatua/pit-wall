// Live timing from F1's own feed (livetiming.formula1.com/signalrcore), which
// needs no account for the topics used here. The hub sends each topic's full
// state on Subscribe, then patches to it. This module merges those patches and
// turns the state into the compact view the page shows. Pure: the page's
// useLiveTiming hook owns the connection, from the viewer's own browser.

import type { RaceSummary } from './api';
import type { Compound } from './race';
import { toCompound } from './race';

/** The topics Pit Wall asks the hub for. Car telemetry (CarData.z, Position.z) is left out. */
export const LIVE_TOPICS = [
  'Heartbeat',
  'SessionInfo',
  'SessionStatus',
  'LapCount',
  'TrackStatus',
  'ExtrapolatedClock',
  'DriverList',
  'TimingData',
  'TimingAppData',
  'RaceControlMessages',
  'WeatherData',
] as const;

/** Each topic's merged state, as the hub sent it. */
export type LiveState = Record<string, unknown>;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Applies one patch to a topic's state, the way the hub means it: objects merge
 * key by key; an object patching an array sets entries by index ("Stints":
 * {"2": {...}} updates the third stint); `_deleted` lists keys to drop.
 * Returns the new value; `target` may be changed in place.
 */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (Array.isArray(target) && isObj(patch)) {
    for (const [k, v] of Object.entries(patch)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0) continue;
      target[i] = mergePatch(target[i], v);
    }
    return target;
  }
  if (!isObj(patch)) return patch;
  const out: Obj = isObj(target) ? target : {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === '_deleted' && Array.isArray(v)) {
      for (const key of v) delete out[String(key)];
      continue;
    }
    out[k] = mergePatch(out[k], v);
  }
  return out;
}

/** Applies one `feed` message (topic, data) to the whole state. */
export function applyFeed(state: LiveState, topic: string, data: unknown): void {
  state[topic] = mergePatch(state[topic], data);
}

// ---------------------------------------------------------------------------
// The view

export type LiveFlag = 'GREEN' | 'YELLOW' | 'SC' | 'VSC' | 'VSC_ENDING' | 'RED' | 'CHEQUERED' | 'NONE';

export interface LiveRow {
  number: number;
  code: string;
  name: string;
  team: string;
  /** '#rrggbb' from the feed. */
  colour: string;
  position: number | null;
  /** Grid slot, races only. */
  grid: number | null;
  /** As the timing screen writes it: '+8.790', '+1 lap', 'Leader', or ''. */
  gap: string;
  interval: string;
  lastLap: string;
  lastLapMark: 'overall' | 'personal' | null;
  bestLap: string;
  tyre: { compound: Compound; age: number | null; fresh: boolean } | null;
  /** Every compound raced on so far, this set included. */
  used: Compound[];
  stops: number;
  inPit: boolean;
  laps: number | null;
  out: 'OUT' | 'DNS' | null;
}

export type MessageTone = 'sc' | 'vsc' | 'red' | 'yellow' | 'green' | 'finish' | 'penalty' | 'other';

export interface LiveMessage {
  utc: string;
  lap: number | null;
  text: string;
  tone: MessageTone;
}

export interface LiveView {
  /** live: a session is running; ended: it just finished (the board stays up); offline: nothing on. */
  status: 'live' | 'ended' | 'offline';
  session: {
    key: number | null;
    /** "Race", "Qualifying", "Practice 1" */
    name: string;
    type: string;
    meeting: string;
    location: string;
    countryCode: string | null;
  } | null;
  lap: { current: number; total: number } | null;
  /** Time left on the session clock, "00:43:12", for timed sessions. */
  remaining: string | null;
  flag: LiveFlag;
  rows: LiveRow[];
  /** Newest first. */
  messages: LiveMessage[];
  weather: { air: number | null; track: number | null; rain: boolean } | null;
  /** When the feed last said anything (ISO). */
  updated: string | null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const int = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number.parseInt(str(v), 10);
  return Number.isFinite(n) ? n : null;
};
const float = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number.parseFloat(str(v));
  return Number.isFinite(n) ? n : null;
};
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : isObj(v) ? Object.values(v) : []);

/** "1L" → "+1 lap"; keeps "+8.790" as it is. */
export function gapLabel(raw: string): string {
  const laps = /^\+?(\d+)\s*L(?:APS?)?$/i.exec(raw.trim());
  if (laps) return `+${laps[1]} lap${laps[1] === '1' ? '' : 's'}`;
  return raw.trim();
}

const TRACK_STATUS: Record<string, LiveFlag> = { '1': 'GREEN', '2': 'YELLOW', '4': 'SC', '5': 'RED', '6': 'VSC', '7': 'VSC_ENDING' };

/** Session states during which the board shows as live. */
const RUNNING = new Set(['Started', 'Aborted', 'Inactive']);

function tone(m: Obj): MessageTone {
  const flag = str(m.Flag).toUpperCase();
  const text = str(m.Message).toUpperCase();
  if (m.Category === 'SafetyCar') return text.includes('VSC') || text.includes('VIRTUAL') ? 'vsc' : 'sc';
  if (flag === 'RED') return 'red';
  if (flag === 'CHEQUERED') return 'finish';
  if (flag === 'YELLOW' || flag === 'DOUBLE YELLOW') return 'yellow';
  if (flag === 'GREEN' || flag === 'CLEAR') return 'green';
  if (text.includes('PENALTY') || text.includes('INVESTIGATION') || text.includes('BLACK AND WHITE')) return 'penalty';
  return 'other';
}

/** Acronyms race control uses that stay in capitals. */
const ACRONYMS = new Set(['FIA', 'VSC', 'SC', 'DRS', 'DNF', 'DSQ', 'PU', 'ERS', 'ICE', 'TV', 'F1']);

/**
 * Race control writes in capitals. "CAR 1 (NOR) TIME 1:30.111 DELETED - TRACK LIMITS"
 * → "Car 1 (NOR) time 1:30.111 deleted - track limits": sentence case, with
 * driver codes and acronyms kept as they are.
 */
export function readable(message: string): string {
  const text = message
    .toLowerCase()
    .replace(/[a-z][a-z0-9]*/g, (w) => (ACRONYMS.has(w.toUpperCase()) ? w.toUpperCase() : w))
    .replace(/\(([a-z]{3})\)/g, (_, code: string) => `(${code.toUpperCase()})`);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Turns the merged state into what the page shows. `streaming` false means no session is on: an empty view. */
export function liveView(state: LiveState, streaming: boolean): LiveView {
  const info = obj(state.SessionInfo);
  const sessionStatus = str(obj(state.SessionStatus).Status) || str(info.SessionStatus);
  const status: LiveView['status'] = !streaming || !isObj(state.SessionInfo) ? 'offline' : RUNNING.has(sessionStatus) ? 'live' : 'ended';
  if (status === 'offline') {
    return { status, session: null, lap: null, remaining: null, flag: 'NONE', rows: [], messages: [], weather: null, updated: null };
  }

  const meeting = obj(info.Meeting);
  const type = str(info.Type);
  const isRace = type === 'Race';
  const lapCount = obj(state.LapCount);
  const current = int(lapCount.CurrentLap);
  const total = int(lapCount.TotalLaps);
  const clock = obj(state.ExtrapolatedClock);

  const drivers = obj(state.DriverList);
  const timing = obj(obj(state.TimingData).Lines);
  const app = obj(obj(state.TimingAppData).Lines);
  const numbers = new Set([...Object.keys(timing), ...Object.keys(drivers).filter((k) => isObj(drivers[k]))]);

  const rows: LiveRow[] = [...numbers].map((key) => {
    const t = obj(timing[key]);
    const d = obj(drivers[key]);
    const a = obj(app[key]);
    const stints = list(a.Stints).filter(isObj);
    const stint = stints.at(-1);
    const last = obj(t.LastLapTime);
    const laps = int(t.NumberOfLaps);
    const stopped = t.Retired === true || t.Stopped === true;
    const out: LiveRow['out'] = stopped && isRace ? (laps === null || laps === 0 ? 'DNS' : 'OUT') : null;
    const position = int(t.Position);
    const gapRaw = str(t.GapToLeader) || str(t.TimeDiffToFastest);
    const intervalRaw = str(obj(t.IntervalToPositionAhead).Value) || str(t.TimeDiffToPositionAhead);
    const colour = /^[0-9a-f]{6}$/i.test(str(d.TeamColour)) ? `#${str(d.TeamColour).toLowerCase()}` : '#6b6b6b';
    const name = [str(d.FirstName), str(d.LastName)].filter(Boolean).join(' ') || str(d.FullName) || key;
    return {
      number: Number(key),
      code: str(d.Tla) || key,
      name,
      team: str(d.TeamName),
      colour,
      position,
      grid: isRace ? int(a.GridPos) : null,
      gap: position === 1 && !gapRaw ? (isRace ? 'Leader' : '') : gapLabel(gapRaw),
      interval: position === 1 ? '' : gapLabel(intervalRaw),
      lastLap: str(last.Value),
      lastLapMark: last.OverallFastest === true ? 'overall' : last.PersonalFastest === true ? 'personal' : null,
      bestLap: str(obj(t.BestLapTime).Value),
      tyre: stint
        ? { compound: toCompound(str(stint.Compound)), age: int(stint.TotalLaps), fresh: str(stint.New).toLowerCase() === 'true' }
        : null,
      used: [...new Set(stints.map((x) => toCompound(str(x.Compound))).filter((c) => c !== 'UNKNOWN'))],
      stops: int(t.NumberOfPitStops) ?? Math.max(0, stints.length - 1),
      inPit: t.InPit === true || t.PitOut === true,
      laps,
      out,
    };
  });
  // Running cars by position, then the cars that are out.
  rows.sort((x, y) => Number(x.out !== null) - Number(y.out !== null) || (x.position ?? 99) - (y.position ?? 99));

  const messages = list(obj(state.RaceControlMessages).Messages)
    .filter(isObj)
    .filter((m) => str(m.Flag).toUpperCase() !== 'BLUE')
    .map<LiveMessage>((m) => ({ utc: str(m.Utc), lap: int(m.Lap), text: readable(str(m.Message)), tone: tone(m) }))
    .reverse()
    .slice(0, 80);

  const chequered = messages.some((m) => m.tone === 'finish') || ['Finished', 'Finalised', 'Ends'].includes(sessionStatus);
  const flag: LiveFlag = chequered ? 'CHEQUERED' : (TRACK_STATUS[str(obj(state.TrackStatus).Status)] ?? 'NONE');

  const weather = isObj(state.WeatherData)
    ? {
        air: float(state.WeatherData.AirTemp),
        track: float(state.WeatherData.TrackTemp),
        rain: str(state.WeatherData.Rainfall) !== '' && str(state.WeatherData.Rainfall) !== '0',
      }
    : null;

  return {
    status,
    session: {
      key: int(info.Key),
      name: str(info.Name),
      type,
      meeting: str(meeting.Name),
      location: str(meeting.Location),
      countryCode: str(obj(meeting.Country).Code) || null,
    },
    lap: current !== null && total !== null ? { current, total } : null,
    remaining: isRace ? null : str(clock.Remaining) || null,
    flag,
    rows,
    messages,
    weather,
    updated: str(obj(state.Heartbeat).Utc) || null,
  };
}

// ---------------------------------------------------------------------------
// When to connect

/** Minutes either side of a race's scheduled start and end when the page goes live. */
const BEFORE_MIN = 15;
const AFTER_MIN = 60;

/** The race on now, give or take a little; null between race weekends. */
export function raceOnNow(races: RaceSummary[], now = Date.now()): RaceSummary | null {
  return (
    races.find(
      (r) =>
        !r.cancelled && now >= Date.parse(r.dateStart) - BEFORE_MIN * 60_000 && now <= Date.parse(r.dateEnd) + AFTER_MIN * 60_000,
    ) ?? null
  );
}
