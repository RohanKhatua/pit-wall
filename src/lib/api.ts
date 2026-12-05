import type { ApiError, RaceSummary, RacesResponse } from '../../shared/api';
import type { RaceBundle } from '../../shared/race';

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal });
  const body = (await res.json().catch(() => null)) as T | ApiError | null;
  if (!res.ok || body === null) {
    throw new Error((body as ApiError | null)?.error ?? `The server answered ${res.status}.`);
  }
  return body as T;
}

const seasons = new Map<number, Promise<RaceSummary[]>>();

export function fetchSeason(year: number): Promise<RaceSummary[]> {
  let pending = seasons.get(year);
  if (!pending) {
    pending = get<RacesResponse>(`/api/races?year=${year}`).then((r) => r.races);
    pending.catch(() => seasons.delete(year));
    seasons.set(year, pending);
  }
  return pending;
}

export function fetchRace(sessionKey: number, signal?: AbortSignal): Promise<RaceBundle> {
  return get<RaceBundle>(`/api/race/${sessionKey}`, signal);
}

export const isFinished = (race: RaceSummary, now = Date.now()) => !race.cancelled && Date.parse(race.dateEnd) < now;

/** The last race with a chequered flag, or null if the season hasn't had one. */
export function latestFinished(races: RaceSummary[], now = Date.now()): RaceSummary | null {
  return races.filter((r) => isFinished(r, now)).at(-1) ?? null;
}

/** Round numbers by session key; cancelled races don't get one. */
export function roundNumbers(races: RaceSummary[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of races) if (!r.cancelled) out.set(r.sessionKey, out.size + 1);
  return out;
}
