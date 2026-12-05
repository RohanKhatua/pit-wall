// What the Worker's /api/* routes return.

/** OpenF1 has data from 2023 on. */
export const FIRST_SEASON = 2023;

export interface RaceSummary {
  sessionKey: number;
  meetingKey: number;
  /** "Qatar Grand Prix" */
  name: string;
  location: string;
  countryCode: string | null;
  dateStart: string;
  dateEnd: string;
  cancelled: boolean;
}

export interface RacesResponse {
  year: number;
  races: RaceSummary[];
}

export interface ApiError {
  error: string;
}
