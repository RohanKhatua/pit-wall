import type {
  OpenF1Driver,
  OpenF1Lap,
  OpenF1Meeting,
  OpenF1Pit,
  OpenF1Position,
  OpenF1RaceControl,
  OpenF1Result,
  OpenF1Session,
  OpenF1Stint,
  RawRace,
} from '../shared/openf1';

/** Fetches one OpenF1 path (e.g. `laps?session_key=1`) and returns its rows; [] when it has none. */
export type GetRows = <T>(path: string) => Promise<T[]>;

export class NotARace extends Error {}

/**
 * Everything a race needs, one endpoint after another. `get` decides how
 * the calls are paced; this only decides which ones to make.
 */
export async function fetchRawRace(get: GetRows, sessionKey: number): Promise<RawRace> {
  const q = `session_key=${sessionKey}`;
  const [session] = await get<OpenF1Session>(`sessions?${q}`);
  if (!session || session.session_name !== 'Race') throw new NotARace(`Session ${sessionKey} is not a Grand Prix race.`);
  const [meeting] = await get<OpenF1Meeting>(`meetings?meeting_key=${session.meeting_key}`);
  return {
    session,
    meeting: meeting ?? null,
    drivers: await get<OpenF1Driver>(`drivers?${q}`),
    laps: await get<OpenF1Lap>(`laps?${q}`),
    stints: await get<OpenF1Stint>(`stints?${q}`),
    pit: await get<OpenF1Pit>(`pit?${q}`),
    position: await get<OpenF1Position>(`position?${q}`),
    race_control: await get<OpenF1RaceControl>(`race_control?${q}`),
    session_result: await get<OpenF1Result>(`session_result?${q}`),
  };
}
