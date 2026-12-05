// The parts of OpenF1's responses (https://openf1.org/docs) that Pit Wall reads.
// Every field can be missing or null for some sessions, so they're typed that way.

export interface OpenF1Session {
  session_key: number;
  meeting_key: number;
  session_name: string;
  session_type?: string | null;
  date_start: string;
  date_end: string;
  year: number;
  location?: string | null;
  country_name?: string | null;
  country_code?: string | null;
  circuit_short_name?: string | null;
  is_cancelled?: boolean | null;
}

export interface OpenF1Meeting {
  meeting_key: number;
  meeting_name?: string | null;
  meeting_official_name?: string | null;
}

export interface OpenF1Driver {
  driver_number: number;
  name_acronym?: string | null;
  full_name?: string | null;
  broadcast_name?: string | null;
  team_name?: string | null;
  team_colour?: string | null;
}

export interface OpenF1Lap {
  driver_number: number;
  lap_number: number;
  date_start?: string | null;
  lap_duration?: number | null;
  is_pit_out_lap?: boolean | null;
}

export interface OpenF1Stint {
  driver_number: number;
  stint_number: number;
  lap_start?: number | null;
  lap_end?: number | null;
  compound?: string | null;
  tyre_age_at_start?: number | null;
}

export interface OpenF1Pit {
  driver_number: number;
  lap_number: number;
  date?: string | null;
  pit_duration?: number | null;
  lane_duration?: number | null;
  stop_duration?: number | null;
}

export interface OpenF1Position {
  driver_number: number;
  date: string;
  position: number;
}

export interface OpenF1RaceControl {
  date: string;
  lap_number?: number | null;
  category?: string | null;
  flag?: string | null;
  scope?: string | null;
  message?: string | null;
  driver_number?: number | null;
}

export interface OpenF1Result {
  driver_number: number;
  position?: number | null;
  number_of_laps?: number | null;
  dnf?: boolean | null;
  dns?: boolean | null;
  dsq?: boolean | null;
  duration?: number | number[] | null;
  gap_to_leader?: number | string | number[] | null;
}

/** Everything one race needs, as fetched from OpenF1. Missing endpoints are empty arrays. */
export interface RawRace {
  session: OpenF1Session;
  meeting: OpenF1Meeting | null;
  drivers: OpenF1Driver[];
  laps: OpenF1Lap[];
  stints: OpenF1Stint[];
  pit: OpenF1Pit[];
  position: OpenF1Position[];
  race_control: OpenF1RaceControl[];
  session_result: OpenF1Result[];
}
