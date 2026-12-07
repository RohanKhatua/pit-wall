import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyFeed, gapLabel, liveView, mergePatch, raceOnNow, readable, type LiveState } from '../shared/live';

/** What F1's hub answered to Subscribe two days after the 2026 Abu Dhabi Grand Prix. */
const snapshot = (): LiveState =>
  JSON.parse(readFileSync(new URL('./fixtures/live-abu-dhabi-2026.json', import.meta.url), 'utf8')) as LiveState;

describe('mergePatch', () => {
  it('merges objects key by key and replaces values', () => {
    expect(mergePatch({ a: 1, b: { c: 2, d: 3 } }, { b: { c: 9 } })).toEqual({ a: 1, b: { c: 9, d: 3 } });
  });

  it('patches arrays by index when the patch is an object', () => {
    const stints = [{ Compound: 'SOFT', TotalLaps: 10 }];
    expect(mergePatch(stints, { '0': { TotalLaps: 11 }, '1': { Compound: 'HARD', TotalLaps: 0 } })).toEqual([
      { Compound: 'SOFT', TotalLaps: 11 },
      { Compound: 'HARD', TotalLaps: 0 },
    ]);
  });

  it('drops keys listed in _deleted', () => {
    expect(mergePatch({ a: 1, b: 2 }, { _deleted: ['b'] })).toEqual({ a: 1 });
  });
});

describe('liveView on the real Abu Dhabi 2026 snapshot', () => {
  const view = liveView(snapshot(), true);
  const row = (code: string) => view.rows.find((r) => r.code === code)!;

  it('reads the session and calls it ended, not live', () => {
    expect(view.status).toBe('ended');
    expect(view.session).toMatchObject({ name: 'Race', type: 'Race', meeting: 'Abu Dhabi Grand Prix', countryCode: 'UAE' });
    expect(view.lap).toEqual({ current: 58, total: 58 });
    expect(view.flag).toBe('CHEQUERED');
  });

  it('orders the running cars by position, leader first', () => {
    const running = view.rows.filter((r) => r.out === null);
    expect(running[0]!.code).toBe('VER');
    expect(running[0]!.gap).toBe('Leader');
    expect(running.map((r) => r.position)).toEqual(running.map((_, i) => i + 1));
  });

  it('formats gaps and lapped cars like a timing screen', () => {
    expect(row('NOR')).toMatchObject({ position: 4, gap: '+8.790', interval: '+6.475', stops: 1, grid: 7 });
    expect(view.rows.some((r) => r.gap === '+1 lap')).toBe(true);
  });

  it('gives the tyre the feed reports, with its total age', () => {
    expect(row('NOR').tyre).toEqual({ compound: 'MEDIUM', age: 27, fresh: true });
  });

  it('puts retired and non-starting cars at the bottom', () => {
    const tail = view.rows.slice(-3);
    expect(tail.every((r) => r.out !== null)).toBe(true);
    expect(row('BOT').out).toBe('OUT');
    expect(view.rows.find((r) => r.number === 41)!.out).toBe('DNS');
  });

  it('keeps race control newest first, without blue flags', () => {
    expect(view.messages[0]!.text).toBe('Black and white flag for car 63 (RUS) - track limits');
    expect(view.messages[0]!.tone).toBe('penalty');
    expect(view.messages.some((m) => m.text.includes('Waved blue'))).toBe(false);
    expect(view.messages.filter((m) => m.tone === 'vsc').length).toBeGreaterThanOrEqual(2);
  });

  it('shows nothing when F1 says no session is on', () => {
    expect(liveView(snapshot(), false)).toMatchObject({ status: 'offline', rows: [], session: null });
  });
});

describe('a live session, patched update by update', () => {
  it('follows position changes, pit stops, new tyres and the safety car', () => {
    const state = snapshot();
    applyFeed(state, 'SessionStatus', { Status: 'Started' });
    applyFeed(state, 'LapCount', { CurrentLap: 30 });
    applyFeed(state, 'TrackStatus', { Status: '4', Message: 'SCDeployed' });
    // Russell (63) takes the lead, Verstappen (3) drops to second; Norris (1) boxes for hards.
    applyFeed(state, 'TimingData', {
      Lines: {
        '63': { Position: '1', GapToLeader: '', IntervalToPositionAhead: { Value: '' } },
        '3': { Position: '2', GapToLeader: '+0.412', IntervalToPositionAhead: { Value: '+0.412' } },
        '1': { InPit: true, NumberOfPitStops: 2 },
      },
    });
    applyFeed(state, 'TimingAppData', { Lines: { '1': { Stints: { '2': { Compound: 'HARD', New: 'true', TotalLaps: 0 } } } } });
    applyFeed(state, 'RaceControlMessages', { Messages: { '161': { Utc: '2026-12-06T13:30:00', Lap: 30, Category: 'SafetyCar', Message: 'SAFETY CAR DEPLOYED' } } });
    // The chequered flag from the snapshot would otherwise win; this is mid-race.
    const rc = state.RaceControlMessages as { Messages: { Flag?: string }[] };
    rc.Messages = rc.Messages.filter((m) => m.Flag !== 'CHEQUERED');

    const view = liveView(state, true);
    expect(view.status).toBe('live');
    expect(view.flag).toBe('SC');
    expect(view.lap).toEqual({ current: 30, total: 58 });
    expect(view.rows.slice(0, 2).map((r) => r.code)).toEqual(['RUS', 'VER']);
    expect(view.rows[0]!.gap).toBe('Leader');
    const nor = view.rows.find((r) => r.code === 'NOR')!;
    expect(nor).toMatchObject({ inPit: true, stops: 2, tyre: { compound: 'HARD', age: 0, fresh: true } });
    expect(view.messages[0]).toMatchObject({ text: 'Safety car deployed', tone: 'sc', lap: 30 });
  });
});

describe('gapLabel', () => {
  it('spells out laps', () => {
    expect(gapLabel('1L')).toBe('+1 lap');
    expect(gapLabel('22L')).toBe('+22 laps');
    expect(gapLabel('+12.345')).toBe('+12.345');
  });
});

describe('raceOnNow', () => {
  const race = (start: string, end: string, cancelled = false) => ({
    sessionKey: 1,
    meetingKey: 1,
    name: 'Test Grand Prix',
    location: 'Test',
    countryCode: null,
    dateStart: start,
    dateEnd: end,
    cancelled,
  });
  const races = [race('2027-03-14T04:00:00Z', '2027-03-14T06:00:00Z')];
  const at = (iso: string) => raceOnNow(races, Date.parse(iso));

  it('is on from 15 minutes before the start to an hour after the scheduled end', () => {
    expect(at('2027-03-14T03:40:00Z')).toBeNull();
    expect(at('2027-03-14T03:50:00Z')?.name).toBe('Test Grand Prix');
    expect(at('2027-03-14T06:59:00Z')).not.toBeNull();
    expect(at('2027-03-14T07:01:00Z')).toBeNull();
  });

  it('ignores cancelled races', () => {
    expect(raceOnNow([race('2027-03-14T04:00:00Z', '2027-03-14T06:00:00Z', true)], Date.parse('2027-03-14T05:00:00Z'))).toBeNull();
  });
});

describe('readable', () => {
  it('puts race control into sentence case, keeping codes and acronyms', () => {
    expect(readable('FIA STEWARDS: TURN 6 INCIDENT INVOLVING CAR 1 (NOR) UNDER INVESTIGATION')).toBe(
      'FIA stewards: turn 6 incident involving car 1 (NOR) under investigation',
    );
    expect(readable('VSC DEPLOYED')).toBe('VSC deployed');
    expect(readable('DRS ENABLED')).toBe('DRS enabled');
    expect(readable('CAR 63 (RUS) TIME 1:30.050 DELETED - TRACK LIMITS AT TURN 1 LAP 57 18:28:25')).toBe(
      'Car 63 (RUS) time 1:30.050 deleted - track limits at turn 1 lap 57 18:28:25',
    );
  });
});
