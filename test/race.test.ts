import { describe, expect, it } from 'vitest';
import { buildRace, neutralisations, toCompound } from '../shared/race';
import { race, raw } from './load';

describe('buildRace on the 2026 Qatar Grand Prix', () => {
  const qatar = race('qatar-2026');

  it('reads the classification', () => {
    expect(qatar.name).toBe('Qatar Grand Prix');
    expect(qatar.totalLaps).toBe(57);
    expect(qatar.drivers).toHaveLength(22);
    expect(qatar.drivers.slice(0, 3).map((d) => d.code)).toEqual(['ANT', 'RUS', 'PIA']);
    expect(qatar.drivers[0]!.gap).toMatch(/^1:\d\d:\d\d\.\d{3}$/);
    const lindblad = qatar.drivers.find((d) => d.code === 'LIN')!;
    expect(lindblad).toMatchObject({ status: 'DNF', finish: null, lapsCompleted: 12 });
  });

  it('builds a lap chart that ends in the classified order', () => {
    for (const d of qatar.drivers.filter((x) => x.status === 'FIN')) {
      expect(d.positions[d.lapsCompleted]).toBe(d.finish);
    }
    // Every lap has each position exactly once.
    for (let lap = 1; lap <= qatar.totalLaps; lap++) {
      const taken = qatar.drivers.map((d) => d.positions[lap]).filter((p) => p != null);
      expect(new Set(taken).size).toBe(taken.length);
      expect(Math.max(...(taken as number[]))).toBe(taken.length);
    }
  });

  it('takes the grid from the timing tower before the start', () => {
    const russell = qatar.drivers.find((d) => d.code === 'RUS')!;
    expect(russell.positions[0]).toBe(1);
  });

  it('closes stints and keeps them in lap order', () => {
    const antonelli = qatar.drivers[0]!;
    expect(antonelli.stints.map((s) => [s.compound, s.lapStart, s.lapEnd])).toEqual([
      ['MEDIUM', 1, 11],
      ['HARD', 12, 35],
      ['HARD', 36, 57],
    ]);
    expect(antonelli.pits.map((p) => p.lap)).toEqual([11, 35]);
    expect(antonelli.pits[0]!.stopTime).toBeGreaterThan(1);
  });

  it('finds the VSC and the fastest lap', () => {
    expect(qatar.neutralisations).toEqual([{ kind: 'VSC', fromLap: 11, toLap: 12 }]);
    expect(qatar.fastestLap).toEqual({ driver: 12, lap: 37, time: 85.407 });
    expect(qatar.notes).toEqual([]);
  });
});

describe('buildRace on messier races', () => {
  it('puts a disqualified car at the back (Bahrain 2025)', () => {
    const bahrain = race('bahrain-2025');
    expect(bahrain.drivers.at(-2)).toMatchObject({ code: 'HUL', status: 'DSQ' });
    expect(bahrain.neutralisations).toEqual([{ kind: 'SC', fromLap: 32, toLap: 35 }]);
  });

  it('reads intermediates and back-to-back safety cars (Silverstone 2025)', () => {
    const silverstone = race('silverstone-2025');
    expect(silverstone.drivers[0]!.stints[0]!.compound).toBe('INTERMEDIATE');
    expect(silverstone.neutralisations.map((n) => n.kind)).toEqual(['VSC', 'VSC', 'SC', 'SC']);
  });

  it('handles red flags, overlapping stints and a missing pit feed (Melbourne 2023)', () => {
    const melbourne = race('melbourne-2023');
    expect(melbourne.neutralisations).toEqual([
      { kind: 'SC', fromLap: 1, toLap: 3 },
      { kind: 'SC', fromLap: 7, toLap: 8 },
      { kind: 'RED', fromLap: 8, toLap: 9 },
      { kind: 'VSC', fromLap: 18, toLap: 19 },
      { kind: 'SC', fromLap: 54, toLap: 55 },
      { kind: 'RED', fromLap: 55, toLap: 56 },
      { kind: 'RED', fromLap: 57, toLap: 58 },
    ]);
    for (const d of melbourne.drivers) {
      for (let i = 1; i < d.stints.length; i++) expect(d.stints[i]!.lapStart).toBe(d.stints[i - 1]!.lapEnd + 1);
    }
    expect(melbourne.notes[0]).toMatch(/inferred from tyre changes/);
    expect(melbourne.drivers[0]!.pits.map((p) => p.lap)).toEqual([7, 55, 57]);
  });

  it('survives a race with no data beyond the session', () => {
    const empty = buildRace({ ...raw('qatar-2026'), drivers: [], laps: [], stints: [], pit: [], position: [], race_control: [], session_result: [] });
    expect(empty.drivers).toEqual([]);
    expect(empty.totalLaps).toBe(0);
    expect(empty.fastestLap).toBeNull();
    expect(empty.notes.length).toBeGreaterThan(0);
  });
});

describe('timing glitches', () => {
  it('fills a lap with no timing rows from the laps either side (Qatar 2026, lap 22)', () => {
    const qatar = race('qatar-2026');
    const hamilton = qatar.drivers.find((d) => d.code === 'HAM')!;
    expect(hamilton.crossings[22]).not.toBeNull();
    // Nobody leaps eight places and straight back because a row is missing.
    for (const d of qatar.drivers) {
      for (const lap of [22, 23]) {
        const [a, b] = [d.positions[lap - 1], d.positions[lap]];
        if (a != null && b != null) expect(Math.abs(a - b)).toBeLessThan(8);
      }
    }
  });

  it('distrusts a lap start that disagrees with the lap times around it (Bahrain 2025, RUS lap 38)', () => {
    const russell = race('bahrain-2025').drivers.find((d) => d.code === 'RUS')!;
    expect(russell.positions.slice(36, 39)).toEqual([2, 2, 2]);
  });
});

describe('neutralisations', () => {
  const rc = (lap: number, message: string, extra: object = {}) => ({
    date: new Date(Date.UTC(2025, 0, 1, 0, lap)).toISOString(),
    lap_number: lap,
    category: 'SafetyCar',
    message,
    ...extra,
  });

  it('runs an unfinished safety car to the flag', () => {
    expect(neutralisations([rc(67, 'SAFETY CAR DEPLOYED')], [], 70)).toEqual([{ kind: 'SC', fromLap: 67, toLap: 70 }]);
  });

  it('reads both spellings of the VSC', () => {
    const rows = [rc(3, 'VSC DEPLOYED'), rc(4, 'VSC ENDING'), rc(9, 'VIRTUAL SAFETY CAR DEPLOYED'), rc(10, 'VIRTUAL SAFETY CAR ENDING')];
    expect(neutralisations(rows, [], 50)).toEqual([
      { kind: 'VSC', fromLap: 3, toLap: 4 },
      { kind: 'VSC', fromLap: 9, toLap: 10 },
    ]);
  });

  it('ignores flags after the chequered flag', () => {
    const rows = [
      rc(50, 'CHEQUERED FLAG', { category: 'Flag', flag: 'CHEQUERED', scope: 'Track' }),
      rc(50, 'RED FLAG', { category: 'Flag', flag: 'RED', scope: 'Track' }),
    ];
    expect(neutralisations(rows, [], 50)).toEqual([]);
  });
});

it('normalises compound names', () => {
  expect(toCompound('soft')).toBe('SOFT');
  expect(toCompound('INTER')).toBe('INTERMEDIATE');
  expect(toCompound('TEST_UNKNOWN')).toBe('UNKNOWN');
  expect(toCompound(null)).toBe('UNKNOWN');
});
