import { FIRST_SEASON, type RaceSummary, type RacesResponse } from '../shared/api';
import type { OpenF1Meeting, OpenF1Session } from '../shared/openf1';
import { BUNDLE_VERSION, buildRace } from '../shared/race';
import { fetchRawRace, NotARace } from './raw';
import { Coalescer, getRows, Pacer, UpstreamError } from './upstream';

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Per isolate: every OpenF1 call waits its turn here. */
const pacer = new Pacer();
/**
 * Per isolate: simultaneous misses for the same thing share one build. They
 * share its text, not a Response: a Response body belongs to the request that
 * made it, and another request reading it throws.
 */
const builds = new Coalescer<{ text: string; status: number; cacheControl: string }>();

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ error: 'Method not allowed' }, 405, { allow: 'GET, HEAD' });
    }

    const ip = request.headers.get('cf-connecting-ip') ?? 'local';
    const { success } = await env.API_RATE_LIMITER.limit({ key: ip });
    if (!success) return json({ error: 'Too many requests. Try again in a minute.' }, 429, { 'retry-after': '60' });

    try {
      if (url.pathname === '/api/races') return await races(url, ctx);
      const match = /^\/api\/race\/(\d{1,6})$/.exec(url.pathname);
      if (match) return await race(Number(match[1]), url, ctx);
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      if (err instanceof UpstreamError) {
        const headers: Record<string, string> = err.retryAfter ? { 'retry-after': String(err.retryAfter) } : {};
        return json({ error: err.message }, err.status, headers);
      }
      if (err instanceof NotARace) return json({ error: err.message }, 404);
      console.error(err);
      return json({ error: 'Something went wrong building this race.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------
// /api/races?year=2025: every Grand Prix of a season

async function races(url: URL, ctx: ExecutionContext): Promise<Response> {
  const thisYear = new Date().getUTCFullYear();
  const year = Number(url.searchParams.get('year') ?? thisYear);
  if (!Number.isInteger(year) || year < FIRST_SEASON || year > thisYear) {
    return json({ error: `Expected a year from ${FIRST_SEASON} to ${thisYear}.` }, 400);
  }
  // Past seasons don't change; this one gains results as races finish.
  const ttl = year < thisYear ? 7 * DAY : HOUR;
  return cached(url, `races/${year}`, ttl, ctx, async () => {
    const sessions = await getRows<OpenF1Session>(pacer, `sessions?year=${year}&session_name=Race`);
    const meetings = await getRows<OpenF1Meeting>(pacer, `meetings?year=${year}`);
    const names = new Map(meetings.map((m) => [m.meeting_key, m.meeting_name]));
    const list: RaceSummary[] = sessions
      .filter((s) => s.session_name === 'Race')
      .sort((a, b) => Date.parse(a.date_start) - Date.parse(b.date_start))
      .map((s) => ({
        sessionKey: s.session_key,
        meetingKey: s.meeting_key,
        name: names.get(s.meeting_key) ?? `${s.country_name ?? s.location ?? 'Unknown'} Grand Prix`,
        location: s.location ?? s.circuit_short_name ?? '',
        countryCode: s.country_code ?? null,
        dateStart: s.date_start,
        dateEnd: s.date_end,
        cancelled: s.is_cancelled === true,
      }));
    return { body: { year, races: list } satisfies RacesResponse };
  });
}

// ---------------------------------------------------------------------------
// /api/race/11428: one race, built into a RaceBundle

async function race(sessionKey: number, url: URL, ctx: ExecutionContext): Promise<Response> {
  return cached(url, `race/${sessionKey}`, 0, ctx, async () => {
    const raw = await fetchRawRace((path) => getRows(pacer, path), sessionKey);
    const ended = Date.parse(raw.session.date_end);
    const sinceEnd = (Date.now() - ended) / 1000;
    if (!(sinceEnd > 0)) {
      return { body: { error: 'This race has not finished yet.' }, status: 409, ttl: 5 * 60 };
    }
    // Timing data settles within a day or two of the flag; after that it's history.
    const ttl = sinceEnd > 2 * DAY ? 30 * DAY : 10 * 60;
    return { body: buildRace(raw), ttl };
  });
}

// ---------------------------------------------------------------------------
// Edge cache

interface Built {
  body: unknown;
  status?: number;
  /** Overrides the default lifetime. */
  ttl?: number;
}

/**
 * Serves `name` from the Cache API, or builds it once (shared by concurrent
 * requests in this isolate), stores it for `ttl` seconds and serves it.
 */
async function cached(url: URL, name: string, ttl: number, ctx: ExecutionContext, build: () => Promise<Built>): Promise<Response> {
  const key = new Request(new URL(`/__cache/v${BUNDLE_VERSION}/${name}`, url.origin).toString());
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return withHeader(hit, 'x-cache', 'HIT');

  const built = await builds.run(name, async () => {
    const result = await build();
    const lifetime = result.ttl ?? ttl;
    const out = {
      text: JSON.stringify(result.body),
      status: result.status ?? 200,
      // Browsers keep it briefly; the edge keeps it for `lifetime`.
      cacheControl: `public, max-age=${Math.min(lifetime, HOUR)}, s-maxage=${lifetime}`,
    };
    ctx.waitUntil(cache.put(key, jsonText(out.text, out.status, { 'cache-control': out.cacheControl })));
    return out;
  });
  return jsonText(built.text, built.status, { 'cache-control': built.cacheControl, 'x-cache': 'MISS' });
}

function withHeader(res: Response, name: string, value: string): Response {
  const copy = new Response(res.body, res);
  copy.headers.set(name, value);
  return copy;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return jsonText(JSON.stringify(body), status, headers);
}

function jsonText(text: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(text, {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}
