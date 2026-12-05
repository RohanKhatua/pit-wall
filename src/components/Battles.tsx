import { useState } from 'react';
import type { PitBattle } from '../../shared/battles';
import type { DriverRace, RaceBundle } from '../../shared/race';
import type { DriverStyle } from '../lib/colour';
import { secs, signed } from '../lib/format';

interface Props {
  race: RaceBundle;
  battles: PitBattle[];
  styles: Map<number, DriverStyle>;
  selected: number[];
  onSelect: (drivers: number[]) => void;
}

type Filter = 'all' | 'worked' | 'failed';
const COLLAPSED = 6;

export function Battles({ race, battles, styles, selected, onSelect }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState(false);
  const byNumber = new Map(race.drivers.map((d) => [d.number, d]));
  const worked = battles.filter((b) => b.worked).length;
  // Clean battles first (a stop under a safety car proves little), then the ones nearest the front.
  const shown = battles
    .filter((b) => filter === 'all' || (filter === 'worked') === b.worked)
    .sort(
      (x, y) =>
        Number(x.neutralised !== null) - Number(y.neutralised !== null) ||
        x.positionsBefore.defender - y.positionsBefore.defender ||
        x.defenderStop.lap - y.defenderStop.lap,
    );
  const visible = expanded ? shown : shown.slice(0, COLLAPSED);

  if (race.drivers.every((d) => d.crossings.every((c, i) => i === 0 || c === null))) {
    return <p className="empty">No lap timing for this race, so there's nothing to compare.</p>;
  }
  if (battles.length === 0) {
    return (
      <p className="empty">
        No close pit battles: no two cars within two places and five seconds stopped within three laps of each other.
      </p>
    );
  }

  return (
    <>
      <div className="battle-bar">
        <p className="battle-count">
          <strong>{battles.length}</strong> pit battle{battles.length === 1 ? '' : 's'}, <strong>{worked}</strong> won by the car
          behind
        </p>
        <div className="segmented" role="group" aria-label="Filter pit battles">
          {(['all', 'worked', 'failed'] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : f === 'worked' ? 'Worked' : 'Failed'}
            </button>
          ))}
        </div>
      </div>
      <ol className="battles">
        {visible.map((b) => {
          const key = `${b.attacker}-${b.defender}-${b.attackerStop.lap}-${b.defenderStop.lap}`;
          const active = selected.length === 2 && selected.includes(b.attacker) && selected.includes(b.defender);
          return (
            <li key={key}>
              <BattleCard
                battle={b}
                attacker={byNumber.get(b.attacker)!}
                defender={byNumber.get(b.defender)!}
                styles={styles}
                active={active}
                onClick={() => onSelect(active ? [] : [b.attacker, b.defender])}
              />
            </li>
          );
        })}
      </ol>
      {shown.length > COLLAPSED && (
        <button type="button" className="more" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show fewer' : `Show all ${shown.length}`}
        </button>
      )}
    </>
  );
}

interface CardProps {
  battle: PitBattle;
  attacker: DriverRace;
  defender: DriverRace;
  styles: Map<number, DriverStyle>;
  active: boolean;
  onClick: () => void;
}

function BattleCard({ battle: b, attacker, defender, styles, active, onClick }: CardProps) {
  const kind = b.kind === 'undercut' ? 'Undercut' : 'Overcut';
  const swatch = (d: DriverRace) => <i className="tick" style={{ background: styles.get(d.number)?.colour }} />;
  return (
    <button
      type="button"
      className={`battle ${b.worked ? 'worked' : 'failed'}${active ? ' active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <span className="battle-kind">
        {kind} {b.worked ? 'worked' : 'failed'}
        {b.neutralised && <span className="flag">under {b.neutralised === 'RED' ? 'red flag' : b.neutralised}</span>}
      </span>
      <span className="battle-line">
        {swatch(attacker)}
        {attacker.code} {b.worked ? 'jumped' : 'stayed behind'} {swatch(defender)}
        {defender.code}
      </span>
      <span className="battle-laps">
        Stopped lap {b.attackerStop.lap} vs {b.defenderStop.lap} · P{b.positionsBefore.attacker} → P{b.positionsAfter.attacker}
      </span>
      <span className="battle-stats">
        <span>
          <small>Gap before</small>
          {signed(b.gapBefore)}
        </span>
        <span>
          <small>Gap after</small>
          {signed(b.gapAfter)}
        </span>
        <span>
          <small>{b.gain >= 0 ? 'Gained' : 'Lost'}</small>
          <strong>{Math.abs(b.gain).toFixed(1)} s</strong>
        </span>
        <span>
          <small>Stops</small>
          {secs(b.attackerStop.stopTime)} / {secs(b.defenderStop.stopTime)}
        </span>
      </span>
    </button>
  );
}
