import { useMemo, useState } from 'react';
import type { LiveFlag, LiveRow, LiveView, MessageTone } from '../../shared/live';
import type { LiveTiming } from '../lib/useLiveTiming';
import { ColumnSwitch, Tower, type BoardRow, type Column } from './Tower';

const FLAG: Record<LiveFlag, { label: string; className: string }> = {
  GREEN: { label: 'Green', className: 'flag-green' },
  YELLOW: { label: 'Yellow', className: 'flag-yellow' },
  SC: { label: 'Safety car', className: 'flag-sc' },
  VSC: { label: 'VSC', className: 'flag-vsc' },
  VSC_ENDING: { label: 'VSC ending', className: 'flag-vsc' },
  RED: { label: 'Red flag', className: 'flag-red' },
  CHEQUERED: { label: 'Chequered', className: 'flag-chequered' },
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

/** The session that's on now, from F1's live timing, as a timing screen. */
export function LiveBoard({ live }: { live: LiveTiming }) {
  const [column, setColumn] = useState<Column>('gap');
  const [lit, setLit] = useState<Set<number>>(() => new Set());
  const view = live.view;
  const rows = useMemo(() => (view ? view.rows.map(boardRow) : []), [view]);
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
          <span className={`live-dot${view?.status === 'live' ? ' on' : ''}`} aria-hidden="true" />
          {view?.status === 'live' ? 'Live now' : 'Live timing'}
        </h2>
        <p>
          Straight from Formula 1's live timing, in your browser, as it happens. Purple is the fastest lap of the session,
          green a driver's own best. Tap a car to mark it.
        </p>
      </div>
      <Deck live={live} view={view} />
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
              <p className="feed-empty">No messages yet.</p>
            ) : (
              <ol>
                {view.messages.map((m, i) => (
                  <li key={`${m.utc}-${i}`} className={`event ${TONE[m.tone]}${i === 0 ? ' now' : ''}`}>
                    <div className="ev-row">
                      <span className="ev-lap num">{m.lap ? `L${m.lap}` : clock(m.utc)}</span>
                      <i className="ev-mark" aria-hidden="true" />
                      <span className="ev-text rc-text">{m.text}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      ) : (
        <p className="empty">{live.phase === 'open' ? 'No timing yet. It fills in when the cars go out.' : 'Connecting to F1 live timing…'}</p>
      )}
    </section>
  );
}

function Deck({ live, view }: { live: LiveTiming; view: LiveView | null }) {
  const flag = FLAG[view?.flag ?? 'NONE'];
  const badge = live.phase !== 'open' ? (live.phase === 'retrying' ? 'Reconnecting' : 'Connecting') : view?.status === 'live' ? 'Live' : 'Ended';
  return (
    <div className={`deck live-deck ${flag.className}`}>
      <div className="deck-row">
        <span className={`live-badge${badge === 'Live' ? ' on' : ''}`}>{badge}</span>
        <p className="lap-count">
          <span className="lap-word">{view?.session ? `${view.session.meeting.replace(/ Grand Prix$/, ' GP')} · ${view.session.name}` : 'F1 live timing'}</span>
          {view?.lap ? (
            <span className="num">
              <strong>{view.lap.current}</strong>/{view.lap.total}
            </span>
          ) : view?.remaining ? (
            <span className="num">
              <strong>{view.remaining}</strong>
            </span>
          ) : (
            <span className="num">
              <strong>—</strong>
            </span>
          )}
        </p>
        {flag.label && (
          <span className="flag-pill">
            <i aria-hidden="true" />
            {flag.label}
          </span>
        )}
        {view?.weather && (
          <p className="weather">
            {view.weather.air !== null && <span>Air {Math.round(view.weather.air)}°</span>}
            {view.weather.track !== null && <span>Track {Math.round(view.weather.track)}°</span>}
            {view.weather.rain && <span>Rain</span>}
          </p>
        )}
      </div>
    </div>
  );
}

/** "2026-12-06T14:31:07" (UTC) → "14:31" in the viewer's time. */
function clock(utc: string): string {
  const t = Date.parse(utc.endsWith('Z') ? utc : `${utc}Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}
