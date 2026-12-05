// Saves a real race from OpenF1 as a test fixture, trimmed to the fields Pit Wall reads.
//   bun scripts/fixture.ts <session_key> <name>
// Paced to stay inside OpenF1's free limits (3 requests/s, 30/min).

import { writeFileSync } from 'node:fs';
import { fetchRawRace, type GetRows } from '../worker/raw';

const [key, name] = process.argv.slice(2);
if (!key || !name) throw new Error('usage: bun scripts/fixture.ts <session_key> <name>');

const KEEP: Record<string, string[]> = {
  laps: ['driver_number', 'lap_number', 'date_start', 'lap_duration', 'is_pit_out_lap'],
  drivers: ['driver_number', 'name_acronym', 'full_name', 'team_name', 'team_colour'],
  position: ['driver_number', 'date', 'position'],
  race_control: ['date', 'lap_number', 'category', 'flag', 'scope', 'message'],
};

const get: GetRows = async <T>(path: string): Promise<T[]> => {
  await new Promise((r) => setTimeout(r, 2100));
  const res = await fetch(`https://api.openf1.org/v1/${path}`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  const rows = (await res.json()) as Record<string, unknown>[];
  const keep = KEEP[path.split('?')[0]!];
  return (keep ? rows.map((r) => Object.fromEntries(keep.map((k) => [k, r[k] ?? null]))) : rows) as T[];
};

const raw = await fetchRawRace(get, Number(key));
// Only the race-control rows the detector or the shading could use.
raw.race_control = raw.race_control.filter(
  (r) => r.category === 'SafetyCar' || (r.scope === 'Track' && r.category === 'Flag'),
);
const file = `test/fixtures/${name}.json`;
writeFileSync(file, JSON.stringify(raw));
console.log(`wrote ${file}`);
