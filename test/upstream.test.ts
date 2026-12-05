import { describe, expect, it } from 'vitest';
import { Coalescer, getRows, Pacer, UpstreamError, type Clock } from '../worker/upstream';

/** A clock that only moves when someone sleeps. */
function fakeClock(): Clock & { t: number } {
  const clock = {
    t: 0,
    now: () => clock.t,
    sleep: async (ms: number) => {
      clock.t += ms;
    },
  };
  return clock;
}

describe('Pacer', () => {
  it('keeps to 3 a second and 30 a minute', async () => {
    const clock = fakeClock();
    const pacer = new Pacer(undefined, clock);
    const times: number[] = [];
    for (let i = 0; i < 40; i++) {
      await pacer.slot();
      times.push(clock.t);
    }
    for (let i = 3; i < times.length; i++) expect(times[i]! - times[i - 3]!).toBeGreaterThanOrEqual(1000);
    for (let i = 30; i < times.length; i++) expect(times[i]! - times[i - 30]!).toBeGreaterThanOrEqual(60_000);
    expect(times.slice(0, 4)).toEqual([0, 0, 0, 1000]);
  });

  it('serves concurrent callers in order', async () => {
    const clock = fakeClock();
    const pacer = new Pacer([{ count: 1, windowMs: 500 }], clock);
    const order: number[] = [];
    await Promise.all([1, 2, 3].map((n) => pacer.slot().then(() => order.push(n))));
    expect(order).toEqual([1, 2, 3]);
    expect(clock.t).toBe(1000);
  });
});

describe('Coalescer', () => {
  it('runs one job for simultaneous callers, then forgets it', async () => {
    const c = new Coalescer<number>();
    let runs = 0;
    const job = () => new Promise<number>((r) => setTimeout(() => r(++runs), 5));
    const [a, b] = await Promise.all([c.run('k', job), c.run('k', job)]);
    expect([a, b, runs, c.size]).toEqual([1, 1, 1, 0]);
    await c.run('k', job);
    expect(runs).toBe(2);
  });
});

describe('getRows', () => {
  const free = new Pacer([{ count: 1000, windowMs: 1 }]);
  const reply = (status: number, body: unknown = []) => async () => new Response(JSON.stringify(body), { status });

  it('treats 404 as no rows', async () => {
    expect(await getRows(free, 'pit?session_key=1', reply(404, { detail: 'No results found.' }))).toEqual([]);
  });

  it('returns rows', async () => {
    expect(await getRows(free, 'pit?session_key=1', reply(200, [{ lap_number: 1 }]))).toEqual([{ lap_number: 1 }]);
  });

  it('explains a closed API during live sessions', async () => {
    await expect(getRows(free, 'laps?session_key=1', reply(401))).rejects.toBeInstanceOf(UpstreamError);
  });
});
