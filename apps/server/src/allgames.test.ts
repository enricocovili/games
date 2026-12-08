import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { registry, getEngine, makeRand, type ServerMsg } from '@enri-games/engine';
import { createApp } from './app';
import { setDelayScale } from './rooms';

let app: ReturnType<typeof createApp>;
let url = '';
beforeAll(async () => {
  setDelayScale(0);
  app = createApp(null);
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', () => r()));
  url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
});
afterAll(() => { setDelayScale(1); return app.close(); });

/** Every registered game must be playable online: a human client (driven by the game's bot on its own view) plus server bots. */
describe('every game works online', () => {
  for (const id of Object.keys(registry)) {
    it(id, async () => {
      const engine = getEngine(id)!;
      const ws = new WebSocket(url);
      await new Promise((r) => ws.once('open', r));
      const rand = makeRand(42);
      let last: Extract<ServerMsg, { t: 'state' }> | null = null;
      let waiting = false; // sent an action, not yet reflected in toAct
      let retries = 0;
      const done = new Promise<Extract<ServerMsg, { t: 'state' }>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${id}: no result in time`)), 170_000);
        // After each act we send a harmless 'name' message; the server answers it with a 'room' message,
        // and because messages are handled in order, every state before that answer already includes our move.
        const tryAct = () => {
          const m = last;
          if (!m || waiting || m.result || !m.toAct.includes(m.seat)) return;
          waiting = true;
          ws.send(JSON.stringify({ t: 'act', a: engine.bot(m.view, m.seat, rand) }));
          ws.send(JSON.stringify({ t: 'name', name: 'Tester' }));
        };
        ws.on('message', (d) => {
          const m = JSON.parse(String(d)) as ServerMsg;
          if (m.t === 'created') ws.send(JSON.stringify({ t: 'start' }));
          if (m.t === 'error' && m.code === 'illegal') { if (++retries > 3) reject(new Error(`${id}: illegal ${m.msg}`)); }
          if (m.t === 'room') { waiting = false; tryAct(); }
          if (m.t !== 'state') return;
          last = m;
          if (m.result) { clearTimeout(timer); resolve(m); return; }
          tryAct();
        });
      });
      ws.send(JSON.stringify({ t: 'hello', client: 'abcdef012345' + id.length, name: 'Tester' }));
      ws.send(JSON.stringify({ t: 'create', game: id, count: engine.counts[0] }));
      const end = await done;
      expect(end.result).toBeTruthy();
      expect(last).not.toBeNull();
      ws.close();
    }, 180_000);
  }
});
