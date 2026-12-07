// A stand-in for F1's live timing hub, for working on the live board between
// race weekends. It answers Subscribe with a real snapshot (Abu Dhabi 2026),
// rewound to look mid-race, then streams a few patches: a lead change, a pit
// stop onto hards with a purple lap, and a safety car.
//
//   bun scripts/mock-hub.ts
//   open http://localhost:5173/?live=1&livehub=ws://localhost:5299
//
// The ?livehub override only works in development builds.

import { readFileSync } from 'node:fs';

/** The one Bun API this needs; the repo's type-check doesn't load Bun's types. */
declare const Bun: { serve(options: object): unknown };

const RS = '\x1e';
const PORT = 5299;
const snap = JSON.parse(readFileSync(new URL('../test/fixtures/live-abu-dhabi-2026.json', import.meta.url), 'utf8'));
snap.SessionStatus = { Status: 'Started' };
snap.LapCount = { CurrentLap: 30, TotalLaps: 58 };
snap.RaceControlMessages.Messages = snap.RaceControlMessages.Messages.filter((m: { Lap: number }) => m.Lap <= 30);

Bun.serve({
  port: PORT,
  fetch: (req: Request, server: { upgrade(req: Request): boolean }) => (server.upgrade(req) ? undefined : new Response('Pit Wall mock hub')),
  websocket: {
    message(ws: { send(data: string): void; readyState: number }, raw: string | Uint8Array) {
      for (const frame of (typeof raw === 'string' ? raw : new TextDecoder().decode(raw)).split(RS).filter(Boolean)) {
        const msg = JSON.parse(frame);
        if (msg.protocol) {
          ws.send('{}' + RS);
          continue;
        }
        if (msg.target !== 'Subscribe') continue;
        ws.send(JSON.stringify({ type: 3, invocationId: msg.invocationId, result: snap }) + RS);
        const feed = (topic: string, data: unknown) =>
          ws.send(JSON.stringify({ type: 1, target: 'feed', arguments: [topic, data, new Date().toISOString()] }) + RS);
        let tick = 0;
        const timer = setInterval(() => {
          if (ws.readyState !== 1) return clearInterval(timer);
          tick++;
          feed('Heartbeat', { Utc: new Date().toISOString() });
          if (tick === 3) {
            feed('TimingData', {
              Lines: {
                '63': { Position: '3', GapToLeader: '+2.0', IntervalToPositionAhead: { Value: '+0.3' } },
                '12': { Position: '4' },
                '1': { Position: '5', InPit: true, NumberOfPitStops: 2 },
              },
            });
          }
          if (tick === 5) {
            feed('TimingAppData', { Lines: { '1': { Stints: { '2': { Compound: 'HARD', New: 'true', TotalLaps: 0 } } } } });
            feed('TimingData', { Lines: { '1': { InPit: false, LastLapTime: { Value: '1:26.990', OverallFastest: true } } } });
          }
          if (tick === 7) {
            feed('LapCount', { CurrentLap: 31 });
            feed('TrackStatus', { Status: '4', Message: 'SCDeployed' });
            const next = String(snap.RaceControlMessages.Messages.length);
            feed('RaceControlMessages', {
              Messages: { [next]: { Utc: new Date().toISOString().slice(0, 19), Lap: 31, Category: 'SafetyCar', Message: 'SAFETY CAR DEPLOYED' } },
            });
          }
        }, 1000);
      }
    },
  },
});
console.log(`Mock hub on ws://localhost:${PORT}`);
