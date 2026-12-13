import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMsg, ServerMsg, RoomInfo, GameResult } from '@enri-games/engine';
import { clientId, getPref, K } from '../lib/prefs';
import { navigate } from '../lib/router';
import { MatchCtl } from '../games/match';
import { sfx } from '../lib/sfx';

export type ConnState = 'connecting' | 'open' | 'lost';

interface GameSnap { view: unknown; toAct: number[]; result: GameResult | null; seat: number; v: number }

/** One WebSocket per room page; reconnects with backoff and rejoins the same seat. */
export function useRoom(code: string, create?: { game: string; count?: number }) {
  const [conn, setConn] = useState<ConnState>('connecting');
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [snap, setSnap] = useState<GameSnap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emotes, setEmotes] = useState<{ seat: number; e: string; at: number }[]>([]);
  const [tick, setTick] = useState(0);
  const ws = useRef<WebSocket | null>(null);
  const codeRef = useRef(code);
  const created = useRef(false);
  // Reconnect only when the user goes to a different room, not when /r/new becomes /r/CODE.
  const [joinKey, setJoinKey] = useState(code);
  useEffect(() => { if (code !== codeRef.current) { codeRef.current = code; setJoinKey(code); } }, [code]);

  const send = useCallback((m: ClientMsg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
  }, []);

  useEffect(() => {
    let closed = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout>;

    const open = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const sock = new WebSocket(`${proto}://${location.host}/ws`);
      ws.current = sock;
      setConn('connecting');
      sock.onopen = () => {
        retry = 0;
        setConn('open');
        sock.send(JSON.stringify({ t: 'hello', client: clientId(), name: getPref(K.name, '') || 'Player' } satisfies ClientMsg));
        if (codeRef.current === 'new' && create && !created.current) {
          created.current = true;
          sock.send(JSON.stringify({ t: 'create', game: create.game, count: create.count } satisfies ClientMsg));
        } else if (codeRef.current !== 'new') {
          sock.send(JSON.stringify({ t: 'join', code: codeRef.current } satisfies ClientMsg));
        }
      };
      sock.onmessage = (ev) => {
        let m: ServerMsg;
        try { m = JSON.parse(ev.data); } catch { return; }
        switch (m.t) {
          case 'created':
            codeRef.current = m.code;
            navigate(`/r/${m.code}`, true);
            break;
          case 'room':
            setRoom(m.room);
            setYou(m.you);
            if (!m.room.started) setSnap(null);
            setError((e) => (e === 'notFound' ? null : e));
            break;
          case 'state':
            setSnap({ view: m.view, toAct: m.toAct, result: m.result, seat: m.seat, v: m.v });
            setTick((t) => t + 1);
            break;
          case 'error':
            setError(m.code === 'illegal' ? m.msg ?? 'illegal' : m.code);
            if (m.code === 'illegal') sfx('back');
            break;
          case 'emote':
            setEmotes((list) => [...list.filter((x) => Date.now() - x.at < 4000), { seat: m.seat, e: m.e, at: Date.now() }]);
            break;
        }
      };
      sock.onclose = () => {
        if (closed) return;
        setConn('lost');
        timer = setTimeout(open, Math.min(8000, 500 * 2 ** retry++));
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws.current?.send(JSON.stringify({ t: 'leave' } satisfies ClientMsg));
      ws.current?.close();
    };
    // `create` is read once on first connect only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinKey]);

  const match: MatchCtl | null = room?.started && snap ? {
    view: snap.view,
    seat: snap.seat,
    players: room.seats.map((s) => ({ name: s?.name ?? '', bot: !!s?.bot, connected: s?.connected })),
    toAct: snap.toAct,
    myTurn: snap.toAct.includes(snap.seat),
    act: (a) => { setError(null); send({ t: 'act', a }); },
    result: snap.result,
    again: () => send({ t: 'again' }),
    canAgain: room.isHost,
    online: true,
    error: error && error !== 'notFound' ? error : null,
    tick,
    emote: (e) => send({ t: 'emote', e }),
    emotes,
  } : null;

  return { conn, room, you, error, send, match, emotes };
}
