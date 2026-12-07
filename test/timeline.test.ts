import { describe, expect, it } from 'vitest';
import { detectBattles } from '../shared/battles';
import { flagAt, raceEvents, towerAt, tyreAt } from '../shared/timeline';
import { codeOf, race } from './load';

const qatar = race('qatar-2026');
const melbourne = race('melbourne-2023');

const order = (bundle: typeof qatar, lap: number) => {
  const code = codeOf(bundle);
  return towerAt(bundle, lap).map((r) => (r.out ? `${code(r.driver)}:${r.out}` : code(r.driver)));
};

describe('towerAt', () => {
  it('lap 0 is the grid, with no timing yet', () => {
    const rows = towerAt(qatar, 0);
    expect(order(qatar, 0).slice(0, 3)).toEqual(['RUS', 'ANT', 'NOR']);
    expect(rows.every((r) => r.gap === null && r.lastLap === null && r.stops === 0)).toBe(true);
  });

  it('matches the lap chart: running order is the order at the line', () => {
    for (const lap of [1, 20, 34, 50]) {
      const rows = towerAt(qatar, lap).filter((r) => r.position !== null);
      for (const r of rows) {
        const d = qatar.drivers.find((x) => x.number === r.driver)!;
        if (d.positions[lap] != null) expect(r.position).toBe(d.positions[lap]);
      }
    }
  });

  it('Qatar lap 34: Russell boxes from the lead and Antonelli leads', () => {
    const rows = towerAt(qatar, 34);
    const code = codeOf(qatar);
    expect(code(rows[0]!.driver)).toBe('ANT');
    const rus = rows.find((r) => code(r.driver) === 'RUS')!;
    expect(rus.position).toBe(2);
    expect(rus.pitting).toBe(true);
    expect(rus.gap).toBeCloseTo(rus.interval!, 5);
  });

  it('gaps grow down the order and lapped cars are counted in laps', () => {
    const rows = towerAt(qatar, qatar.totalLaps).filter((r) => r.position !== null);
    expect(rows[0]!.gap).toBeNull();
    const onLead = rows.filter((r) => r.lapsDown === 0 && r.position! > 1).map((r) => r.gap!);
    expect(onLead).toEqual([...onLead].sort((a, b) => a - b));
    expect(rows.find((r) => codeOf(qatar)(r.driver) === 'BOT')!.lapsDown).toBe(3);
  });

  it('retired cars drop to the bottom once they are out', () => {
    expect(order(qatar, 12)).not.toContain('LIN:DNF');
    expect(order(qatar, 13).at(-1)).toBe('LIN:DNF');
    expect(order(melbourne, 1)).toContain('LEC:DNF');
  });

  it('marks the fastest lap so far in purple, and never lap 1', () => {
    expect(towerAt(qatar, 1).every((r) => r.lastLapMark === null)).toBe(true);
    const rows = towerAt(qatar, 37);
    const purple = rows.filter((r) => r.lastLapMark === 'overall');
    expect(purple.map((r) => codeOf(qatar)(r.driver))).toEqual(['ANT']);
    expect(purple[0]!.lastLap).toBeCloseTo(qatar.fastestLap!.time, 3);
  });

  it('tyre age counts laps on the set, including laps it had already done', () => {
    const d = qatar.drivers.find((x) => x.code === 'ANT')!;
    const first = d.stints[0]!;
    expect(tyreAt(d, 0)).toEqual({ compound: first.compound, age: first.tyreAge });
    expect(tyreAt(d, 5)!.age).toBe((first.tyreAge ?? 0) + 5);
  });
});

describe('flagAt', () => {
  it('follows the neutralisations, the grid and the flag', () => {
    expect(flagAt(qatar, 0)).toBe('GRID');
    expect(flagAt(qatar, 11)).toBe('VSC');
    expect(flagAt(qatar, 13)).toBe('GREEN');
    expect(flagAt(qatar, qatar.totalLaps)).toBe('CHEQUERED');
    expect(flagAt(melbourne, 9)).toBe('RED');
  });
});

describe('raceEvents', () => {
  const events = raceEvents(qatar, detectBattles(qatar));
  const at = (lap: number) => events.filter((e) => e.lap === lap).map((e) => e.text);

  it('is in lap order, from pole to the flag', () => {
    expect(events[0]!.text).toBe('RUS starts from pole');
    expect(events.at(-1)!.text).toBe('Chequered flag: ANT wins');
    expect(events.map((e) => e.lap)).toEqual([...events.map((e) => e.lap)].sort((a, b) => a - b));
  });

  it('reports flags, stops, lead changes and battle verdicts on their laps', () => {
    expect(at(11)).toContain('Virtual safety car');
    expect(at(13)).toContain('Green flag: racing resumes');
    expect(at(34)).toContain('ANT takes the lead from RUS');
    expect(at(34)).toContain('RUS pits from P1: Hard → Hard, 10.3 s');
    expect(at(36)).toContain('Overcut worked: ANT jumped RUS (lap 35 vs 34)');
    expect(at(13)).toContain('LIN retires from P17');
  });

  it('says a first-lap retirement happened on lap 1', () => {
    const texts = raceEvents(melbourne).map((e) => `${e.lap} ${e.text}`);
    expect(texts).toContain('1 LEC retires on lap 1');
    expect(texts).toContain('8 Red flag');
  });
});
