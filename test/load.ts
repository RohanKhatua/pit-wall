import { readFileSync } from 'node:fs';
import type { RawRace } from '../shared/openf1';
import { buildRace, type RaceBundle } from '../shared/race';

/** Real races from OpenF1, trimmed by `bun scripts/fixture.ts`. */
export type FixtureName = 'qatar-2026' | 'bahrain-2025' | 'silverstone-2025' | 'melbourne-2023';

export function raw(name: FixtureName): RawRace {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as RawRace;
}

export function race(name: FixtureName): RaceBundle {
  return buildRace(raw(name));
}

export const codeOf = (bundle: RaceBundle) => (n: number) => bundle.drivers.find((d) => d.number === n)?.code ?? String(n);
