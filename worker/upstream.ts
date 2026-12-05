// Pacing for calls to OpenF1, whose free tier allows 3 requests a second and
// 30 a minute. Each isolate queues its own calls; the edge cache in front means
// a race is fetched from OpenF1 once, then served from cache for weeks.

export const OPENF1 = 'https://api.openf1.org/v1/';
const USER_AGENT = 'pit-wall (+https://github.com/RohanKhatua/pit-wall)';
const TIMEOUT_MS = 15_000;

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

/** Hands out request slots one at a time so no window ever holds more than its limit. */
export class Pacer {
  private granted: number[] = [];
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly limits: { count: number; windowMs: number }[] = [
      { count: 3, windowMs: 1_000 },
      { count: 30, windowMs: 60_000 },
    ],
    private readonly clock: Clock = realClock,
  ) {}

  /** Resolves when the caller may send one request. */
  slot(): Promise<void> {
    const turn = this.queue.then(() => this.take());
    this.queue = turn.catch(() => {});
    return turn;
  }

  private async take(): Promise<void> {
    for (;;) {
      const now = this.clock.now();
      const longest = Math.max(...this.limits.map((l) => l.windowMs));
      this.granted = this.granted.filter((t) => t > now - longest);
      let wait = 0;
      for (const { count, windowMs } of this.limits) {
        const inWindow = this.granted.filter((t) => t > now - windowMs);
        if (inWindow.length >= count) wait = Math.max(wait, inWindow[inWindow.length - count]! + windowMs - now);
      }
      if (wait <= 0) {
        this.granted.push(now);
        return;
      }
      await this.clock.sleep(wait);
    }
  }
}

/** Shares one in-flight promise among callers asking for the same key. */
export class Coalescer<T> {
  private inFlight = new Map<string, Promise<T>>();

  run(key: string, work: () => Promise<T>): Promise<T> {
    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = work().finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    return pending;
  }

  get size(): number {
    return this.inFlight.size;
  }
}

/** GET one OpenF1 path as rows. 404 means "no rows" in OpenF1. One retry after a 429. */
export async function getRows<T>(pacer: Pacer, path: string, fetcher: typeof fetch = fetch): Promise<T[]> {
  for (let attempt = 0; ; attempt++) {
    await pacer.slot();
    let res: Response;
    try {
      res = await fetcher(OPENF1 + path, {
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new UpstreamError('OpenF1 did not answer in time.', 504);
    }
    if (res.status === 404) return [];
    if (res.status === 429) {
      const retryAfter = Math.min(30, Number(res.headers.get('retry-after')) || 2);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
        continue;
      }
      throw new UpstreamError('OpenF1 is busy right now.', 503, retryAfter);
    }
    if (res.status === 401 || res.status === 403) {
      // OpenF1 closes free access while a session is live.
      throw new UpstreamError('OpenF1 is not serving free data right now, usually because a session is live. Try again after it ends.', 503, 300);
    }
    if (!res.ok) throw new UpstreamError(`OpenF1 answered ${res.status}.`, 502);
    const body: unknown = await res.json();
    return Array.isArray(body) ? (body as T[]) : [];
  }
}
