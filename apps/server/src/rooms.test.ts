import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import type { ServerMsg, ClientMsg, BriscolaView } from '@enri-games/engine';
import { createApp } from './app';

let app: ReturnType<typeof createApp>;
let url = '';

beforeAll(async () => {
  app = createApp(null);
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', () => r()));
  url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
});
afterAll(() => app.close());

class Client {
  ws!: WebSocket;
  msgs: ServerMsg[] = [];
  waiters: { pred: (m: ServerMsg) => boolean; res: (m: ServerMsg) => void }[] = [];
  constructor(public id: string, public name: string) {}
  async open() {
    this.ws = new WebSocket(url);
    await new Promise((r) => this.ws.once('open', r));
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => (w.pred(m) ? (w.res(m), false) : true));
    });
    this.send({ t: 'hello', client: this.id, name: this.name });
    return this;
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  wait<T extends ServerMsg>(pred: (m: ServerMsg) => boolean, ms = 5000): Promise<T> {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error(`timeout waiting (${this.name})`)), ms);
      this.waiters.push({ pred, res: (m) => { clearTimeout(timer); res(m as T); } });
    });
  }
  lastState() { return [...this.msgs].reverse().find((m) => m.t === 'state') as Extract<ServerMsg, { t: 'state' }> | undefined; }
  close() { this.ws.close(); }
}

describe('rooms', () => {
  it('two humans create, join, play a full briscola game; hands stay private', async () => {
    const a = await new Client('aaaaaaaaaaaa', 'Anna').open();
    const b = await new Client('bbbbbbbbbbbb', 'Beppe').open();
    a.send({ t: 'create', game: 'briscola', count: 2 });
    const created = await a.wait<Extract<ServerMsg, { t: 'created' }>>((m) => m.t === 'created');
    expect(created.code).toMatch(/^[A-Z]{5}$/);
    b.send({ t: 'join', code: created.code });
    await b.wait((m) => m.t === 'room' && m.room.seats.filter(Boolean).length === 2);

    // only the host can start
    b.send({ t: 'start' });
    await b.wait((m) => m.t === 'error' && m.code === 'notHost');
    a.send({ t: 'start' });
    await a.wait((m) => m.t === 'state');
    await b.wait((m) => m.t === 'state');

    let guard = 0;
    for (;;) {
      if (++guard > 200) throw new Error('game did not finish');
      const sa = a.lastState()!, sb = b.lastState()!;
      if (sa.result && sb.result) break;
      const va = sa.view as BriscolaView, vb = sb.view as BriscolaView;
      // privacy: A's view never contains B's hand and vice versa
      for (const c of vb.hand) if (c !== va.trump) expect(JSON.stringify(va)).not.toContain(`"${c}"`);
      const mover = sa.toAct.includes(sa.seat) ? a : sb.toAct.includes(sb.seat) ? b : null;
      const v = mover === a ? va : vb;
      const before = Math.max(sa.v, sb.v);
      if (mover && v.phase === 'play') mover.send({ t: 'act', a: { card: v.hand[0] } });
      await Promise.all([a, b].map((c) => c.wait((m) => m.t === 'state' && m.v > before, 4000)));
    }
    const res = a.lastState()!.result!;
    expect(res.scores!.reduce((x, y) => x + y, 0)).toBe(120);
    a.close(); b.close();
  }, 120_000);

  it('rejects an illegal move and an action out of turn', async () => {
    const a = await new Client('cccccccccccc', 'Carla').open();
    a.send({ t: 'create', game: 'briscola', count: 2 });
    await a.wait((m) => m.t === 'created');
    a.send({ t: 'start' }); // empty seat becomes a bot
    const st = await a.wait<Extract<ServerMsg, { t: 'state' }>>((m) => m.t === 'state');
    a.send({ t: 'act', a: { card: 'zz' } });
    await a.wait((m) => m.t === 'error' && m.code === 'illegal');
    expect(st.toAct).toEqual([0]);
    a.close();
  });

  it('reconnecting with the same client id gets the same seat back', async () => {
    const a = await new Client('dddddddddddd', 'Dario').open();
    a.send({ t: 'create', game: 'briscola', count: 2 });
    const { code } = await a.wait<Extract<ServerMsg, { t: 'created' }>>((m) => m.t === 'created');
    a.send({ t: 'start' });
    await a.wait((m) => m.t === 'state');
    a.close();
    await new Promise((r) => setTimeout(r, 100));
    const a2 = await new Client('dddddddddddd', 'Dario').open();
    const roomP = a2.wait<Extract<ServerMsg, { t: 'room' }>>((m) => m.t === 'room');
    const stP = a2.wait<Extract<ServerMsg, { t: 'state' }>>((m) => m.t === 'state');
    a2.send({ t: 'join', code });
    const room = await roomP;
    expect(room.you).toBe(0);
    const st = await stP;
    expect(st.seat).toBe(0);
    expect((st.view as BriscolaView).hand.length).toBe(3);
    a2.close();
  });

  it('unknown room → notFound; spectators get a seat -1 view', async () => {
    const a = await new Client('eeeeeeeeeeee', 'Elio').open();
    a.send({ t: 'join', code: 'QQQQQ' });
    await a.wait((m) => m.t === 'error' && m.code === 'notFound');
    a.send({ t: 'create', game: 'briscola', count: 2 });
    const { code } = await a.wait<Extract<ServerMsg, { t: 'created' }>>((m) => m.t === 'created');
    a.send({ t: 'start' });
    await a.wait((m) => m.t === 'state');
    const s = await new Client('ffffffffffff', 'Spy').open();
    const stP = s.wait<Extract<ServerMsg, { t: 'state' }>>((m) => m.t === 'state');
    s.send({ t: 'join', code });
    const st = await stP;
    expect(st.seat).toBe(-1);
    expect((st.view as BriscolaView).hand).toEqual([]);
    a.close(); s.close();
  });
});
