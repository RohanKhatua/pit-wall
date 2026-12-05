import type { RaceBundle } from '../../shared/race';
import type { DriverStyle } from '../lib/colour';
import { lapTime } from '../lib/format';

interface Props {
  race: RaceBundle;
  styles: Map<number, DriverStyle>;
}

/** Winner, fastest lap, stops and neutralisations, in one strip. */
export function Summary({ race, styles }: Props) {
  const winner = race.drivers.find((d) => d.finish === 1) ?? null;
  const fastest = race.fastestLap ? race.drivers.find((d) => d.number === race.fastestLap!.driver) : null;
  const stops = race.drivers.reduce((n, d) => n + d.pits.filter((p) => p.tyreChange).length, 0);
  const finishers = race.drivers.filter((d) => d.status === 'FIN' && d.stints.length > 0);
  const stopCounts = new Map<number, number>();
  for (const d of finishers) {
    const n = d.pits.filter((p) => p.tyreChange).length;
    stopCounts.set(n, (stopCounts.get(n) ?? 0) + 1);
  }
  const common = [...stopCounts].sort((a, b) => b[1] - a[1])[0];
  const counts = { SC: 0, VSC: 0, RED: 0 };
  for (const n of race.neutralisations) counts[n.kind]++;
  const neutralText = [
    counts.SC && `${counts.SC} SC`,
    counts.VSC && `${counts.VSC} VSC`,
    counts.RED && `${counts.RED} red`,
  ].filter(Boolean);

  return (
    <dl className="summary">
      <div className="cell">
        <dt>Winner</dt>
        <dd className="big">
          {winner ? (
            <>
              <i className="tick" style={{ background: styles.get(winner.number)?.colour }} />
              {winner.name}
            </>
          ) : (
            '–'
          )}
        </dd>
        <dd className="sub">{winner ? `${winner.team} · ${winner.gap ?? ''}` : 'No classification yet'}</dd>
      </div>
      <div className="cell">
        <dt>Fastest lap</dt>
        <dd className="big num">{race.fastestLap ? lapTime(race.fastestLap.time) : '–'}</dd>
        <dd className="sub">{fastest ? `${fastest.name}, lap ${race.fastestLap!.lap}` : 'No lap times'}</dd>
      </div>
      <div className="cell">
        <dt>Pit stops</dt>
        <dd className="big num">{stops}</dd>
        <dd className="sub">
          {common ? `Most finishers stopped ${common[0] === 1 ? 'once' : common[0] === 0 ? 'never' : `${common[0]} times`}` : 'No stint data'}
        </dd>
      </div>
      <div className="cell">
        <dt>Safety cars</dt>
        <dd className="big num">{race.neutralisations.length === 0 ? 'None' : neutralText.join(' · ')}</dd>
        <dd className="sub">
          {race.neutralisations.length === 0
            ? 'No safety car all race'
            : race.neutralisations.map((n) => `${n.kind} ${n.fromLap === n.toLap ? n.fromLap : `${n.fromLap}–${n.toLap}`}`).join(' · ')}
        </dd>
      </div>
    </dl>
  );
}
