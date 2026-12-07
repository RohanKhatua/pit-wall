import { describe, expect, it } from 'vitest';
import {
  aroundLap,
  liveBehind,
  liveRunners,
  pitLossOf,
  recordHistory,
  replayLapTime,
  replayRunners,
  seconds,
  stopsOwed,
  strategyAt,
  type LiveHistory,
  type LiveTimingRow,
  type Runner,
  type StrategyInput,
} from '../shared/strategy';
import { towerAt } from '../shared/timeline';
import { codeOf, race } from './load';

const car = (driver: number, behind: number, extra: Partial<Runner> = {}): Runner => ({
  driver,
  position: 0,
  behind,
  trend: [],
  compound: 'MEDIUM',
  used: ['MEDIUM'],
  pitting: false,
  ...extra,
});

/** A field in order, positions filled in. */
const field = (...cars: Runner[]) => cars.map((c, i) => ({ ...c, position: i + 1 }));

const input = (runners: Runner[], extra: Partial<StrategyInput> = {}): StrategyInput => ({
  runners,
  lapTime: 90,
  pitLoss: 20,
  neutral: null,
  lap: 20,
  totalLaps: 50,
  ...extra,
});

describe('strategyAt: where a car rejoins', () => {
  const runners = field(car(1, 0), car(2, 4), car(3, 15), car(4, 21), car(5, 45));

  it('puts the stopping car back among the cars a stop-length behind it', () => {
    const r = strategyAt(input(runners)).rejoins.get(1)!;
    expect(r.behind).toBe(20);
    expect(r.position).toBe(3);
    expect(r.ahead).toEqual({ driver: 3, by: 5 });
    expect(r.after).toEqual({ driver: 4, by: 1 });
    expect(r.free).toBe(false);
  });

  it('calls it a free stop when the car behind is further back than a stop costs', () => {
    const r = strategyAt(input(runners)).rejoins.get(4)!;
    expect(r).toMatchObject({ position: 4, free: true, after: { driver: 5 } });
  });

  it('makes a stop cheaper behind a safety car', () => {
    const s = strategyAt(input(runners, { neutral: 'SC' }));
    expect(s.pitLoss).toBe(10);
    expect(s.rejoins.get(1)!.position).toBe(2);
  });
});

describe('strategyAt: net positions', () => {
  it('counts the stop a car still owes under the two-compound rule', () => {
    const runners = field(
      car(1, 0, { used: ['HARD'] }),
      car(2, 12, { used: ['MEDIUM', 'HARD'] }),
      car(3, 30, { used: ['SOFT', 'HARD'] }),
    );
    const net = strategyAt(input(runners)).net;
    expect(net.map((n) => [n.driver, n.net, n.owes])).toEqual([
      [2, 1, 0],
      [1, 2, 1],
      [3, 3, 0],
    ]);
  });

  it('owes nothing in a wet race', () => {
    expect(stopsOwed(car(1, 0, { used: ['INTERMEDIATE'] }), true)).toBe(0);
    expect(stopsOwed(car(1, 0, { used: ['SOFT', 'SOFT'] }), false)).toBe(1);
  });
});

describe('strategyAt: striking distance', () => {
  it('finds cars within a second, and cars closing in before the flag', () => {
    const runners = field(
      car(1, 0, { trend: [0, 0, 0] }),
      car(2, 0.7, { trend: [1.2, 1, 0.7] }),
      car(3, 4.7, { trend: [6.7, 5.7, 4.7] }),
      car(4, 9.7, { trend: [9.7, 9.7, 9.7] }),
    );
    const fights = strategyAt(input(runners)).fights;
    expect(fights).toHaveLength(2);
    expect(fights[0]).toMatchObject({ attacker: 2, defender: 1, laps: 0 });
    expect(fights[1]!.attacker).toBe(3);
    expect(fights[1]!.closing).toBeCloseTo(0.75);
    expect(fights[1]!.laps).toBe(4);
  });

  it('lists nothing while the field is neutralised', () => {
    const runners = field(car(1, 0), car(2, 0.4));
    expect(strategyAt(input(runners, { neutral: 'VSC' })).fights).toEqual([]);
  });
});

describe('aroundLap', () => {
  it('wraps time behind into a share of the lap', () => {
    expect(aroundLap(45, 90)).toBe(0.5);
    expect(aroundLap(135, 90)).toBe(0.5);
  });
});

describe('on real races', () => {
  it('measures what a green-flag stop costs', () => {
    expect(pitLossOf(race('bahrain-2025'))).toBeGreaterThan(20);
    expect(pitLossOf(race('bahrain-2025'))).toBeLessThan(27);
    expect(pitLossOf(race('silverstone-2025'))).toBeGreaterThan(20);
  });

  it('Silverstone 2025, lap 30: Piastri could stop and come out fourth, behind Hulkenberg', () => {
    const silverstone = race('silverstone-2025');
    const code = codeOf(silverstone);
    const rows = towerAt(silverstone, 30);
    const s = strategyAt({
      runners: replayRunners(silverstone, rows, 30),
      lapTime: replayLapTime(rows)!,
      pitLoss: pitLossOf(silverstone)!,
      neutral: null,
      lap: 30,
      totalLaps: silverstone.totalLaps,
    });
    const leader = rows[0]!.driver;
    expect(code(leader)).toBe('PIA');
    const rejoin = s.rejoins.get(leader)!;
    expect(rejoin.position).toBe(4);
    expect(code(rejoin.ahead!.driver)).toBe('HUL');
    // Norris, 3.2 s back and gaining, gets within a second before the end.
    const nor = s.fights.find((f) => code(f.attacker) === 'NOR')!;
    expect(code(nor.defender)).toBe('PIA');
    expect(nor.closing).toBeGreaterThan(0);
  });

  it('Bahrain 2025, lap 15: the leader on the road is not the leader on strategy', () => {
    const bahrain = race('bahrain-2025');
    const code = codeOf(bahrain);
    const rows = towerAt(bahrain, 15);
    const s = strategyAt({
      runners: replayRunners(bahrain, rows, 15),
      lapTime: replayLapTime(rows)!,
      pitLoss: pitLossOf(bahrain)!,
      neutral: null,
      lap: 15,
      totalLaps: bahrain.totalLaps,
    });
    const lec = s.net.find((n) => code(n.driver) === 'LEC')!;
    expect(lec.position).toBe(1);
    expect(lec.owes).toBe(1);
    expect(lec.net).toBeGreaterThan(1);
  });
});

describe('from the live feed', () => {
  const row = (number: number, position: number, gap: string, interval: string, extra: Partial<LiveTimingRow> = {}): LiveTimingRow => ({
    number,
    position,
    gap,
    interval,
    lastLap: '1:30.000',
    tyre: { compound: 'MEDIUM' },
    used: ['MEDIUM'],
    stops: 0,
    inPit: false,
    laps: 20,
    out: null,
    ...extra,
  });

  it('reads times', () => {
    expect(seconds('1:28.575')).toBeCloseTo(88.575);
    expect(seconds('+8.790')).toBeCloseTo(8.79);
    expect(seconds('+1 lap')).toBeNull();
  });

  it('adds up intervals for lapped cars, whose gap is in laps', () => {
    const behind = liveBehind([row(1, 1, 'Leader', ''), row(2, 2, '+80.000', '+80.000'), row(3, 3, '+1 lap', '+3.500')]);
    expect(behind.get(3)).toBeCloseTo(83.5);
  });

  it('builds a trend from the laps on the current tyres only', () => {
    const history: LiveHistory = new Map();
    const lapOf = (lap: number, gap: string, stops = 0) => [row(1, 1, 'Leader', '', { laps: lap }), row(2, 2, gap, gap, { laps: lap, stops })];
    recordHistory(history, lapOf(20, '+3.0'));
    recordHistory(history, lapOf(21, '+2.5'));
    recordHistory(history, lapOf(22, '+2.0'));
    expect(liveRunners(lapOf(22, '+2.0'), history)[1]!.trend).toEqual([3, 2.5, 2]);
    recordHistory(history, lapOf(23, '+24.0', 1));
    expect(liveRunners(lapOf(23, '+24.0', 1), history)[1]!.trend).toEqual([24]);
  });
});
