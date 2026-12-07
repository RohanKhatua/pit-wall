import { useEffect, useState } from 'react';
import { applyFeed, LIVE_TOPICS, liveView, type LiveState, type LiveView } from '../../shared/live';
import { recordHistory, type LiveHistory } from '../../shared/strategy';

/**
 * F1's live timing hub. The page connects to it straight from the viewer's
 * browser: no account is needed, and F1 turns away datacenter addresses, so a
 * server in the middle would be the weak link. It skips SignalR's negotiate
 * step (which has no CORS headers) and opens the WebSocket directly.
 */
const F1_HUB = 'wss://livetiming.formula1.com/signalrcore';
/** In development, ?livehub=ws://localhost:… points at a stand-in hub for testing between race weekends. */
const HUB = (import.meta.env.DEV && new URLSearchParams(location.search).get('livehub')) || F1_HUB;
const RS = '\x1e';
/** SignalR drops clients that say nothing for 30 s. */
const PING_MS = 15_000;
/** The feed sends many small patches a second; the board redraws at most this often. */
const PUBLISH_MS = 1000;

export interface LiveTiming {
  phase: 'connecting' | 'open' | 'retrying';
  view: LiveView | null;
  /** Each car's recent laps, for who is closing on whom. Kept across reconnects. */
  history: LiveHistory;
}

/** Connects while `enabled` and the tab is visible; reconnects with backoff if the socket drops. */
export function useLiveTiming(enabled: boolean): LiveTiming | null {
  const [live, setLive] = useState<LiveTiming | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let state: LiveState = {};
    let dirty = false;
    const history: LiveHistory = new Map();
    const show = (phase: LiveTiming['phase']) => {
      const view = liveView(state, true);
      recordHistory(history, view.rows);
      setLive({ phase, view, history: new Map(history) });
    };
    let ping: ReturnType<typeof setInterval> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let stopped = false;

    const publish = setInterval(() => {
      if (!dirty) return;
      dirty = false;
      show('open');
    }, PUBLISH_MS);

    const open = () => {
      if (stopped || ws || document.hidden) return;
      setLive((prev) => ({ phase: attempts === 0 ? 'connecting' : 'retrying', view: prev?.view ?? null, history }));
      const socket = new WebSocket(HUB);
      ws = socket;
      let handshaken = false;
      socket.onopen = () => socket.send(JSON.stringify({ protocol: 'json', version: 1 }) + RS);
      socket.onmessage = (event) => {
        for (const frame of String(event.data).split(RS)) {
          if (!frame) continue;
          let msg: { type?: number; target?: string; arguments?: unknown[]; result?: unknown; error?: string };
          try {
            msg = JSON.parse(frame) as typeof msg;
          } catch {
            continue;
          }
          if (!handshaken) {
            handshaken = true;
            socket.send(JSON.stringify({ type: 1, target: 'Subscribe', arguments: [LIVE_TOPICS], invocationId: '0' }) + RS);
          } else if (msg.type === 3) {
            // Subscribe's answer: every topic's full state.
            if (msg.error) return socket.close();
            state = (msg.result && typeof msg.result === 'object' ? msg.result : {}) as LiveState;
            attempts = 0;
            dirty = false;
            show('open');
            ping = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ type: 6 }) + RS), PING_MS);
          } else if (msg.type === 1 && msg.target?.toLowerCase() === 'feed' && Array.isArray(msg.arguments)) {
            const [topic, data] = msg.arguments;
            if (typeof topic === 'string') {
              applyFeed(state, topic, data);
              dirty = true;
            }
          } else if (msg.type === 7) {
            socket.close();
          }
        }
      };
      socket.onclose = () => {
        clearInterval(ping);
        if (ws === socket) ws = null;
        if (stopped || document.hidden) return;
        attempts++;
        setLive((prev) => ({ phase: 'retrying', view: prev?.view ?? null, history }));
        retry = setTimeout(open, Math.min(30_000, 2000 * 2 ** Math.min(attempts - 1, 4)));
      };
    };

    // A hidden tab lets go of the socket; coming back reconnects and gets a fresh snapshot.
    const onVisibility = () => {
      if (document.hidden) ws?.close();
      else open();
    };
    document.addEventListener('visibilitychange', onVisibility);
    open();

    return () => {
      stopped = true;
      clearInterval(publish);
      clearInterval(ping);
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisibility);
      ws?.close();
      setLive(null);
    };
  }, [enabled]);

  return enabled ? live : null;
}
