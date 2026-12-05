import { describe, expect, it } from 'vitest';
import { describeBattle, detectBattles, type PitBattle } from '../shared/battles';
import type { DriverRace, Neutralisation, RaceBundle } from '../shared/race';
import { codeOf, race } from './load';

// --- Real races --------------------------------------------------------------

const headlines = (name: Parameters<typeof race>[0]) => {
  const bundle = race(name);
  const battles = detectBattles(bundle);
  return { battles, lines: battles.map((b) => describeBattle(b, codeOf(bundle))), code: codeOf(bundle) };
};

describe('detectBattles on real races', () => {
  it('Qatar 2026: Antonelli overcut Russell for the lead', () => {
    const { battles, lines, code } = headlines('qatar-2026');
    expect(lines).toContain('Overcut worked: ANT jumped RUS (lap 35 vs 34)');
    const lead = battles.find((b) => code(b.attacker) === 'ANT')!;
    expect(lead.positionsBefore).toEqual({ attacker: 2, defender: 1 });
    expect(lead.gapBefore).toBeCloseTo(0.59, 2);
    expect(lead.gain).toBeCloseTo(9.264, 2);
    expect(lead.neutralised).toBeNull();

    expect(lines).toContain('Undercut worked: BEA jumped LAW (lap 13 vs 16)');
    expect(lines).toContain('Undercut worked: LEC jumped HAD (lap 30 vs 31)');
  });

  it('Qatar 2026: stops under the VSC are flagged', () => {
    const { battles, code } = headlines('qatar-2026');
    const vsc = battles.filter((b) => b.neutralised === 'VSC').map((b) => `${code(b.attacker)}-${code(b.defender)}`);
    expect(vsc).toEqual(expect.arrayContaining(['SAI-HUL', 'CAM-SAI']));
  });

  it('Bahrain 2025: Norris could not undercut Russell', () => {
    const { lines } = headlines('bahrain-2025');
    expect(lines).toContain('Undercut failed: NOR stayed behind RUS (lap 10 vs 13)');
    expect(lines).toContain('Undercut worked: OCO jumped DOO (lap 8 vs 9)');
  });

  it('Silverstone 2025: Norris overcut Piastri for the win', () => {
    const { battles, lines, code } = headlines('silverstone-2025');
    expect(lines).toContain('Overcut worked: NOR jumped PIA (lap 44 vs 43)');
    const win = battles.find((b) => code(b.attacker) === 'NOR' && code(b.defender) === 'PIA')!;
    expect(win.positionsAfter).toEqual({ attacker: 1, defender: 2 });
  });

  it('Melbourne 2023: tyre changes under the red flag are marked as such', () => {
    const { battles } = headlines('melbourne-2023');
    expect(battles.length).toBeGreaterThan(0);
    for (const b of battles.filter((x) => x.attackerStop.lap === 7 || x.defenderStop.lap === 8)) {
      expect(b.neutralised).toBe('RED');
    }
  });

  it('every battle is internally consistent', () => {
    for (const name of ['qatar-2026', 'bahrain-2025', 'silverstone-2025', 'melbourne-2023'] as const) {
      for (const b of headlines(name).battles) {
        expect(b.gapBefore).toBeGreaterThan(0); // the attacker starts behind
        expect(b.worked).toBe(b.gapAfter < 0);
        expect(b.worked).toBe(b.positionsAfter.attacker < b.positionsAfter.defender);
        expect(b.kind === 'undercut').toBe(b.attackerStop.lap < b.defenderStop.lap);
        expect(Math.abs(b.attackerStop.lap - b.defenderStop.lap)).toBeLessThanOrEqual(3);
        expect(Math.abs(b.positionsBefore.attacker - b.positionsBefore.defender)).toBeLessThanOrEqual(2);
      }
    }
  });
});

// --- Synthetic races -----------------------------------------------------------

/** A car lapping at `pace` with per-lap extra seconds (pit losses, new-tyre gains). */
function car(number: number, laps: number, start: number, pace: number, extra: Record<number, number>, pits: number[]): DriverRace {
  const crossings: number[] = [0];
  let t = start;
  for (let lap = 1; lap <= laps; lap++) crossings.push((t += pace + (extra[lap] ?? 0)));
  return {
    number,
    code: `C${number}`,
    name: `Car ${number}`,
    team: 'Team',
    colour: '#000000',
    finish: null,
    status: 'FIN',
    lapsCompleted: laps,
    gap: null,
    positions: [],
    crossings,
    lapTimes: crossings.map((c, i) => (i === 0 ? null : c - crossings[i - 1]!)),
    stints: [],
    pits: pits.map((lap) => ({ lap, laneTime: 22, stopTime: 2.4, tyreChange: true })),
  };
}

function bundle(drivers: DriverRace[], neutral: Neutralisation[] = []): RaceBundle {
  const totalLaps = Math.max(...drivers.map((d) => d.lapsCompleted));
  for (const d of drivers) d.positions = new Array(totalLaps + 1).fill(null);
  for (let lap = 1; lap <= totalLaps; lap++) {
    [...drivers].sort((a, b) => a.crossings[lap]! - b.crossings[lap]!).forEach((d, i) => (d.positions[lap] = i + 1));
  }
  return {
    version: 0,
    sessionKey: 1,
    meetingKey: 1,
    year: 2025,
    name: 'Test Grand Prix',
    location: 'Test',
    countryCode: null,
    dateStart: '',
    dateEnd: '',
    totalLaps,
    drivers,
    neutralisations: neutral,
    fastestLap: null,
    notes: [],
  };
}

// Pit loss spread over in-lap (+3) and out-lap (+17); new tyres are 2 s a lap quicker.
const stop = (inLap: number, freshFrom: number, until: number) => {
  const extra: Record<number, number> = { [inLap]: 3, [inLap + 1]: 17 };
  for (let lap = freshFrom; lap <= until; lap++) extra[lap] = (extra[lap] ?? 0) - 2;
  return extra;
};

describe('detectBattles rules', () => {
  it('an undercut that works: the car behind stops first and comes out ahead', () => {
    // Car 1 leads by 1 s. Car 2 stops on lap 5, car 1 on lap 7.
    const leader = car(1, 12, 0, 90, stop(7, 8, 12), [7]);
    const chaser = car(2, 12, 1, 90, stop(5, 6, 12), [5]);
    const [b, ...rest] = detectBattles(bundle([leader, chaser])) as [PitBattle];
    expect(rest).toEqual([]);
    expect(b).toMatchObject({ kind: 'undercut', worked: true, attacker: 2, defender: 1, beforeLap: 4, afterLap: 8 });
    expect(b.gapBefore).toBeCloseTo(1);
    // Car 2 had two laps on new tyres while car 1 was on old ones: 4 s gained.
    expect(b.gain).toBeCloseTo(4);
    expect(b.gapAfter).toBeCloseTo(-3);
    expect(describeBattle(b, (n) => `C${n}`)).toBe('Undercut worked: C2 jumped C1 (lap 5 vs 7)');
  });

  it('an undercut that fails when the gap is too big to cover', () => {
    const leader = car(1, 12, 0, 90, stop(7, 8, 12), [7]);
    const chaser = car(2, 12, 4.5, 90, stop(5, 6, 12), [5]);
    const [b] = detectBattles(bundle([leader, chaser]));
    expect(b).toMatchObject({ kind: 'undercut', worked: false, attacker: 2 });
    expect(b!.gapAfter).toBeCloseTo(0.5);
  });

  it('an overcut: the car behind stays out and the leader loses time on its out-lap', () => {
    // Car 1 leads by 1 s and stops first; its out-lap is slow (+22). Car 2 stops two laps later.
    const leaderExtra = { 5: 3, 6: 22 };
    const leader = car(1, 12, 0, 90, leaderExtra, [5]);
    const chaser = car(2, 12, 1, 90, stop(7, 8, 12), [7]);
    const [b] = detectBattles(bundle([leader, chaser]));
    expect(b).toMatchObject({ kind: 'overcut', worked: true, attacker: 2, defender: 1 });
    expect(describeBattle(b!, (n) => `C${n}`)).toBe('Overcut worked: C2 jumped C1 (lap 7 vs 5)');
  });

  it('ignores cars that were too far apart, stops too far apart, and same-lap stops', () => {
    const farApart = [car(1, 12, 0, 90, stop(7, 8, 12), [7]), car(2, 12, 6, 90, stop(5, 6, 12), [5])];
    expect(detectBattles(bundle(farApart))).toEqual([]);
    const lateResponse = [car(1, 15, 0, 90, stop(9, 10, 15), [9]), car(2, 15, 1, 90, stop(5, 6, 15), [5])];
    expect(detectBattles(bundle(lateResponse))).toEqual([]);
    expect(detectBattles(bundle(lateResponse), { maxLapGap: 4 })).toHaveLength(1);
    const sameLap = [car(1, 12, 0, 90, stop(5, 6, 12), [5]), car(2, 12, 1, 90, stop(5, 6, 12), [5])];
    expect(detectBattles(bundle(sameLap))).toEqual([]);
  });

  it('ignores a battle when either car stops again inside the window', () => {
    const leader = car(1, 12, 0, 90, stop(7, 8, 12), [7]);
    const chaser = car(2, 12, 1, 90, stop(5, 6, 12), [5, 8]);
    expect(detectBattles(bundle([leader, chaser]))).toEqual([]);
  });

  it('ignores drive-throughs and stops with no lap after them', () => {
    const leader = car(1, 8, 0, 90, stop(7, 8, 8), [7]);
    const chaser = car(2, 8, 1, 90, stop(5, 6, 8), [5]);
    chaser.pits[0]!.tyreChange = false;
    expect(detectBattles(bundle([leader, chaser]))).toEqual([]);
    chaser.pits[0]!.tyreChange = true;
    // The leader's out-lap would be lap 8, the last lap: still judged.
    expect(detectBattles(bundle([leader, chaser]))).toHaveLength(1);
    const lastLap = [car(1, 7, 0, 90, {}, [7]), car(2, 7, 1, 90, {}, [5])];
    expect(detectBattles(bundle(lastLap))).toEqual([]);
  });

  it('flags stops made under a safety car', () => {
    const leader = car(1, 12, 0, 90, stop(7, 8, 12), [7]);
    const chaser = car(2, 12, 1, 90, stop(5, 6, 12), [5]);
    const [b] = detectBattles(bundle([leader, chaser], [{ kind: 'SC', fromLap: 6, toLap: 7 }]));
    expect(b!.neutralised).toBe('SC');
  });

  it('skips laps with missing timing', () => {
    const leader = car(1, 12, 0, 90, stop(7, 8, 12), [7]);
    const chaser = car(2, 12, 1, 90, stop(5, 6, 12), [5]);
    const race = bundle([leader, chaser]);
    chaser.crossings[8] = null;
    expect(detectBattles(race)).toEqual([]);
  });
});
