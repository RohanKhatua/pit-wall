import { useMemo, useState } from 'react';
import type { LiveFlag, LiveRow, LiveView, MessageTone } from '../../shared/live';
import type { LiveTiming } from '../lib/useLiveTiming';
import { LivePitWindow } from './PitWindow';
import { ColumnSwitch, Tower, type BoardRow, type Column } from './Tower';

/** The bar takes the colour of the flag that's out, so the class carries the state and the words name it. */
const FLAG: Record<LiveFlag, { label: string; className: string }> = {
  GREEN: { label: 'Green flag', className: 'flag-green' },
  YELLOW: { label: 'Yellow flag', className: 'flag-yellow' },
  SC: { label: 'Safety car', className: 'flag-sc' },
  VSC: { label: 'Virtual safety car', className: 'flag-vsc' },
  VSC_ENDING: { label: 'Virtual safety car ending', className: 'flag-vsc' },
  RED: { label: 'Red flag', className: 'flag-red' },
  CHEQUERED: { label: 'Chequered flag', className: 'flag-chequered' },
  NONE: { label: '', className: '' },
};

const TONE: Record<MessageTone, string> = {
  sc: 'ev-flag-sc',
  vsc: 'ev-flag-vsc',
  red: 'ev-flag-red',
  yellow: 'ev-yellow',
  green: 'ev-green',
  finish: 'ev-finish',
  penalty: 'ev-out',
  other: 'ev-other',
};

function boardRow(r: LiveRow): BoardRow {
  return {
    driver: r.number,
    position: r.out ?? (r.position === null ? '' : String(r.position)),
    change: r.out === null && r.grid !== null && r.position !== null ? r.grid - r.position : null,
    code: r.code,
    name: r.name,
    colour: r.colour,
    gap: r.gap,
    interval: r.interval,
    lastLap: r.lastLap,
    lastLapMark: r.lastLapMark,
    tyre: r.tyre,
    stops: r.stops,
    pitting: r.inPit,
    out: r.out === null ? null : r.out === 'DNS' ? 'DNS' : r.laps ? `Out L${r.laps + 1}` : 'Out',
  };
}

/** What the heading says before the session's name: the one place the board says it's live. */
function stateOf(live: LiveTiming): { text: string; on: boolean } {
  if (live.phase === 'retrying') return { text: 'Reconnecting', on: false };
  if (live.phase !== 'open' || !live.view) return { text: 'Connecting', on: false };
  return live.view.status === 'live' ? { text: 'Live', on: true } : { text: 'Finished', on: false };
}

/** "Abu Dhabi Grand Prix" + "Race" → "Abu Dhabi Grand Prix race". */
function sessionTitle(view: LiveView | null): string {
  if (!view?.session) return 'Formula 1 live timing';
  return `${view.session.meeting} ${view.session.name.toLowerCase()}`.trim();
}

/** The session that's on now, from F1's live timing, as a timing screen. */
export function LiveBoard({ live }: { live: LiveTiming }) {
  const [column, setColumn] = useState<Column>('gap');
  const [lit, setLit] = useState<Set<number>>(() => new Set());
  const view = live.view;
  const rows = useMemo(() => (view ? view.rows.map(boardRow) : []), [view]);
  const state = stateOf(live);
  const toggle = (n: number) =>
    setLit((s) => {
      const next = new Set(s);
      if (!next.delete(n)) next.add(n);
      return next;
    });

  return (
    <section className="panel live-panel" aria-labelledby="live-h">
      <div className="panel-head">
        <h2 id="live-h">
          <span className={`live-state${state.on ? ' on' : ''}`}>{state.text}</span>
          {sessionTitle(view)}
        </h2>
        <p>
          Timing straight from Formula 1, updating as it happens. Purple is the fastest lap of the session, green a driver's
          best. Tap a car to mark it.
        </p>
      </div>
      {view && <Deck view={view} />}
      {view && view.rows.length > 0 ? (
        <div className="board">
          <div className="tower-wrap">
            <ColumnSwitch column={column} onColumn={setColumn} />
            <Tower rows={rows} column={column} lit={lit} animateMs={450} onToggle={toggle} />
          </div>
          <section className="feed" aria-label="Race control">
            <h3>
              Race control <span className="num">{view.messages.length}</span>
            </h3>
            {view.messages.length === 0 ? (
              <p className="feed-empty">No messages from race control yet.</p>
            ) : (
              <ol>
                {view.messages.map((m, i) => (
                  <li key={`${m.utc}-${i}`} className={`event ${TONE[m.tone]}${i === 0 ? ' now' : ''}`}>
                    <div className="ev-row">
                      <span className="ev-lap num">{m.lap ? `L${m.lap}` : clock(m.utc)}</span>
                      <i className="ev-mark" aria-hidden="true" />
                      <span className="ev-text">{m.text}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      ) : (
        <p className="empty">
          {live.phase === 'open' ? 'The timing fills in when the cars go out.' : 'Connecting to Formula 1 live timing.'}
        </p>
      )}
      {view && view.rows.length > 0 && view.session?.type === 'Race' && (
        <section className="live-pit" aria-labelledby="live-pit-h">
          <h3 id="live-pit-h">Pit window</h3>
          <LivePitWindow view={view} history={live.history} marked={[...lit]} />
        </section>
      )}
    </section>
  );
}

/** The flag that's out, the lap (or the clock), the weather. */
function Deck({ view }: { view: LiveView }) {
  const flag = FLAG[view.flag];
  return (
    <div className={`deck live-deck ${flag.className}`}>
      <div className="deck-row">
        <div className="flag-block">
          {flag.label && (
            <span className="flag-word">
              <i aria-hidden="true" />
              {flag.label}
            </span>
          )}
          {view.weather && (
            <p className="weather">
              {view.weather.air !== null && <span>Air {Math.round(view.weather.air)}°C</span>}
              {view.weather.track !== null && <span>Track {Math.round(view.weather.track)}°C</span>}
              {view.weather.rain && <span>Rain</span>}
            </p>
          )}
        </div>
        {view.lap ? (
          <p className="lap-count">
            <span className="lap-word">Lap</span>
            <span className="lap-figure">
              {view.lap.current}
              <small>/{view.lap.total}</small>
            </span>
          </p>
        ) : view.remaining ? (
          <p className="lap-count">
            <span className="lap-word">Time left</span>
            <span className="lap-figure">{view.remaining}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** "2026-12-06T14:31:07" (UTC) → "14:31" in the viewer's time. */
function clock(utc: string): string {
  const t = Date.parse(utc.endsWith('Z') ? utc : `${utc}Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}
