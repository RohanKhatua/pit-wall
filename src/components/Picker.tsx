import { useState } from 'react';
import { FIRST_SEASON, type RaceSummary } from '../../shared/api';
import { isFinished, roundNumbers } from '../lib/api';

interface Props {
  year: number;
  thisYear: number;
  races: RaceSummary[] | null;
  sessionKey: number | null;
  onYear: (year: number) => void;
  onRace: (sessionKey: number) => void;
}

export function Picker({ year, thisYear, races, sessionKey, onYear, onRace }: Props) {
  const years = [];
  for (let y = thisYear; y >= FIRST_SEASON; y--) years.push(y);
  const [now] = useState(() => Date.now());
  const rounds = roundNumbers(races ?? []);
  return (
    <div className="picker">
      <label className="field">
        <span>Season</span>
        <select value={year} onChange={(e) => onYear(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      <label className="field field-race">
        <span>Race</span>
        <select
          value={sessionKey ?? ''}
          disabled={!races}
          onChange={(e) => onRace(Number(e.target.value))}
        >
          {!races && <option value="">Loading…</option>}
          {races?.map((r) => {
            const done = isFinished(r, now);
            const note = r.cancelled ? ' (cancelled)' : done ? '' : ' (upcoming)';
            return (
              <option key={r.sessionKey} value={r.sessionKey} disabled={!done}>
                {rounds.has(r.sessionKey) ? `${String(rounds.get(r.sessionKey)).padStart(2, '0')} · ` : '–– · '}
                {r.name.replace(/ Grand Prix$/, ' GP')}
                {note}
              </option>
            );
          })}
        </select>
      </label>
    </div>
  );
}
