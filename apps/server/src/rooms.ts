import { WebSocket } from 'ws';
import { getEngine, makeRand, randomSeed, GameEngine, IllegalAction, ClientMsg, ServerMsg, RoomInfo, PlayerInfo, ROOM_CODE_RE } from '@enri-games/engine';

const BOT_NAMES = ['Marco', 'Giulia', 'Luca', 'Sofia', 'Paolo', 'Chiara', 'Nico', 'Elena', 'Gianni'];
const BOT_DELAY = 800;
/** Multiplier for every UI pause (bot thinking time, pending steps). Tests set it near 0. */
let delayScale = 1;
export function setDelayScale(x: number) { delayScale = x; }
const AWAY_AUTOPLAY_MS = 30_000;
const IDLE_ROOM_MS = 30 * 60_000;
const MAX_ROOMS = 500;

type Occupant =
  | { kind: 'human'; client: string; name: string }
  | { kind: 'bot'; name: string };

export interface Conn {
  ws: WebSocket;
  client: string | null;
  name: string;
  room: Room | null;
}

export class Room {
  code: string;
  game: string;
  engine: GameEngine;
  count: number;
  seats: (Occupant | null)[];
  host: string;
  conns = new Set<Conn>();
  state: unknown = null;
  version = 0;
  lastActive = Date.now();
  rand = makeRand(randomSeed());
  timer: NodeJS.Timeout | null = null;
  awaySince = new Map<string, number>();

  constructor(code: string, game: string, engine: GameEngine, count: number, host: string) {
    this.code = code;
    this.game = game;
    this.engine = engine;
    this.count = count;
    this.seats = Array(count).fill(null);
    this.host = host;
  }

  seatOf(client: string | null): number | null {
    if (!client) return null;
    const i = this.seats.findIndex((s) => s?.kind === 'human' && s.client === client);
    return i < 0 ? null : i;
  }

  connected(client: string) {
    for (const c of this.conns) if (c.client === client) return true;
    return false;
  }

  info(forClient: string | null): RoomInfo {
    const hostSeat = this.seatOf(this.host);
    return {
      code: this.code,
      game: this.game,
      count: this.count,
      counts: this.engine.counts,
      seats: this.seats.map((s) => s && {
        name: s.name,
        bot: s.kind === 'bot',
        human: s.kind === 'human',
        connected: s.kind === 'bot' || this.connected(s.client),
      }),
      hostSeat,
      isHost: forClient === this.host,
      started: this.state !== null,
    };
  }

  send(c: Conn, m: ServerMsg) {
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(m));
  }

  broadcastRoom() {
    for (const c of this.conns) this.send(c, { t: 'room', room: this.info(c.client), you: this.seatOf(c.client) });
  }

  sendState(c: Conn) {
    if (this.state === null) return;
    const seat = this.seatOf(c.client) ?? -1;
    this.send(c, {
      t: 'state',
      view: this.engine.view(this.state, seat),
      toAct: this.engine.toAct(this.state),
      result: this.engine.result(this.state),
      seat,
      v: this.version,
    });
  }

  broadcastState() {
    for (const c of this.conns) this.sendState(c);
  }

  touch() { this.lastActive = Date.now(); }

  /** Hand control to the next connected human if the host is gone. */
  fixHost() {
    if (this.connected(this.host)) return;
    const next = this.seats.find((s) => s?.kind === 'human' && this.connected(s.client));
    if (next && next.kind === 'human') this.host = next.client;
  }

  start() {
    const players: PlayerInfo[] = [];
    let b = 0;
    this.seats = this.seats.map((s) => s ?? { kind: 'bot', name: this.freeBotName(b++) });
    for (const s of this.seats) players.push({ name: s!.name, bot: s!.kind === 'bot' });
    const ctx = { players, seed: randomSeed(), options: this.engine.defaultOptions(this.count) };
    this.state = this.state !== null && this.engine.rematch
      ? this.engine.rematch(this.state, ctx)
      : this.engine.setup(ctx);
    this.version++;
    this.broadcastRoom();
    this.broadcastState();
    this.schedule();
  }

  freeBotName(i: number) {
    const used = new Set(this.seats.filter(Boolean).map((s) => s!.name));
    return BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${i + 1}`;
  }

  commit(next: unknown) {
    this.state = next;
    this.version++;
    this.touch();
    this.broadcastState();
    this.schedule();
  }

  /** Drive automatic steps, bot turns, and autoplay for players who are away. */
  schedule() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const s = this.state;
    if (s === null || this.engine.result(s)) return;
    const p = this.engine.pending(s);
    if (p) {
      this.timer = setTimeout(() => { this.timer = null; this.commit(this.engine.step(s)); }, p.delay * delayScale);
      return;
    }
    const now = Date.now();
    let wait = Infinity;
    let actor: number | null = null;
    for (const seat of this.engine.toAct(s)) {
      const occ = this.seats[seat];
      if (!occ) continue;
      if (occ.kind === 'bot') { actor = seat; wait = BOT_DELAY * delayScale; break; }
      if (!this.connected(occ.client)) {
        const since = this.awaySince.get(occ.client) ?? now;
        const left = Math.max(BOT_DELAY * delayScale, since + AWAY_AUTOPLAY_MS - now);
        if (left < wait) { wait = left; actor = seat; }
      }
    }
    if (actor === null) return;
    const seat = actor;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.state !== s) return;
      try {
        const a = this.engine.bot(this.engine.view(s, seat), seat, this.rand);
        this.commit(this.engine.apply(s, seat, a));
      } catch (e) {
        console.error(`[${this.code}] bot error`, e);
      }
    }, wait);
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    for (const c of this.conns) c.room = null;
    this.conns.clear();
  }
}

export class Lobby {
  rooms = new Map<string, Room>();
  private sweeper: NodeJS.Timeout;

  constructor() {
    this.sweeper = setInterval(() => this.sweep(), 60_000);
    this.sweeper.unref();
  }

  newCode(): string {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O to avoid confusion with 1/0
    for (;;) {
      let c = '';
      for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)];
      if (!this.rooms.has(c)) return c;
    }
  }

  stop() { clearInterval(this.sweeper); }

  sweep() {
    const now = Date.now();
    for (const [code, r] of this.rooms) {
      if (r.conns.size === 0 && now - r.lastActive > IDLE_ROOM_MS) { r.dispose(); this.rooms.delete(code); }
    }
  }

  detach(c: Conn) {
    const r = c.room;
    if (!r) return;
    r.conns.delete(c);
    c.room = null;
    if (c.client && !r.connected(c.client)) r.awaySince.set(c.client, Date.now());
    // Before the game starts, a departing player frees their seat.
    if (r.state === null && c.client && !r.connected(c.client)) {
      const i = r.seatOf(c.client);
      if (i !== null) r.seats[i] = null;
    }
    r.fixHost();
    r.touch();
    r.broadcastRoom();
    r.schedule();
  }

  attach(c: Conn, r: Room) {
    if (c.room && c.room !== r) this.detach(c);
    c.room = r;
    r.conns.add(c);
    if (c.client) r.awaySince.delete(c.client);
    if (r.state === null && c.client && r.seatOf(c.client) === null) {
      const free = r.seats.findIndex((s) => s === null);
      if (free >= 0) r.seats[free] = { kind: 'human', client: c.client, name: c.name };
    }
    r.fixHost();
    r.touch();
    r.broadcastRoom();
    r.sendState(c);
    r.schedule();
  }

  handle(c: Conn, m: ClientMsg) {
    const err = (code: Extract<ServerMsg, { t: 'error' }>['code'], msg?: string) =>
      c.ws.readyState === WebSocket.OPEN && c.ws.send(JSON.stringify({ t: 'error', code, msg } satisfies ServerMsg));

    if (m.t === 'hello') {
      if (typeof m.client !== 'string' || !/^[a-f0-9]{8,64}$/.test(m.client)) return err('badRequest');
      c.client = m.client;
      c.name = cleanName(m.name);
      return;
    }
    if (!c.client) return err('badRequest', 'say hello first');
    const r = c.room;

    switch (m.t) {
      case 'create': {
        const engine = getEngine(m.game);
        if (!engine) return err('notFound', 'unknown game');
        if (this.rooms.size >= MAX_ROOMS) { this.sweep(); if (this.rooms.size >= MAX_ROOMS) return err('full', 'server busy'); }
        const count = engine.counts.includes(m.count ?? 0) ? m.count! : engine.counts[0];
        const room = new Room(this.newCode(), m.game, engine, count, c.client);
        this.rooms.set(room.code, room);
        c.ws.send(JSON.stringify({ t: 'created', code: room.code } satisfies ServerMsg));
        this.attach(c, room);
        return;
      }
      case 'join': {
        const code = String(m.code || '').toUpperCase();
        const room = ROOM_CODE_RE.test(code) ? this.rooms.get(code) : undefined;
        if (!room) return err('notFound');
        this.attach(c, room);
        return;
      }
      case 'leave':
        this.detach(c);
        return;
      case 'name': {
        c.name = cleanName(m.name);
        if (!r) return;
        const i = r.seatOf(c.client);
        if (i !== null) { (r.seats[i] as { name: string }).name = c.name; r.broadcastRoom(); }
        return;
      }
    }

    if (!r) return err('notFound');
    r.touch();
    const isHost = r.host === c.client;

    switch (m.t) {
      case 'seat': {
        if (r.state !== null) return err('started');
        if (!Number.isInteger(m.seat) || m.seat < 0 || m.seat >= r.count || r.seats[m.seat]) return err('badRequest');
        const cur = r.seatOf(c.client);
        if (cur !== null) r.seats[cur] = null;
        r.seats[m.seat] = { kind: 'human', client: c.client, name: c.name };
        r.broadcastRoom();
        return;
      }
      case 'bot': {
        if (!isHost) return err('notHost');
        if (r.state !== null) return err('started');
        if (!Number.isInteger(m.seat) || m.seat < 0 || m.seat >= r.count) return err('badRequest');
        const occ = r.seats[m.seat];
        if (m.on && !occ) r.seats[m.seat] = { kind: 'bot', name: r.freeBotName(m.seat) };
        else if (!m.on && occ && (occ.kind === 'bot' || occ.client !== c.client)) r.seats[m.seat] = null;
        r.broadcastRoom();
        return;
      }
      case 'count': {
        if (!isHost) return err('notHost');
        if (r.state !== null) return err('started');
        if (!r.engine.counts.includes(m.n)) return err('badRequest');
        const keep = r.seats.filter(Boolean) as Occupant[];
        const humans = keep.filter((s) => s.kind === 'human');
        if (humans.length > m.n) return err('full');
        // keep humans first, then bots, trimmed to the new size
        const next: (Occupant | null)[] = Array(m.n).fill(null);
        let i = 0;
        for (const s of [...humans, ...keep.filter((s) => s.kind === 'bot')]) if (i < m.n) next[i++] = s;
        r.count = m.n;
        r.seats = next;
        r.broadcastRoom();
        return;
      }
      case 'start':
        if (!isHost) return err('notHost');
        if (r.state !== null && !r.engine.result(r.state)) return err('started');
        r.start();
        return;
      case 'again':
        if (!isHost) return err('notHost');
        if (r.state === null || !r.engine.result(r.state)) return err('badRequest');
        r.start();
        return;
      case 'lobby':
        if (!isHost) return err('notHost');
        if (r.state !== null && !r.engine.result(r.state)) return err('started');
        r.state = null;
        // bots that were auto-added stay; humans who left free their seats
        r.seats = r.seats.map((s) => (s && s.kind === 'human' && !r.connected(s.client) ? null : s));
        r.version++;
        r.broadcastRoom();
        return;
      case 'act': {
        if (r.state === null) return err('badRequest');
        const seat = r.seatOf(c.client);
        if (seat === null) return err('illegal', 'spectator');
        try {
          r.commit(r.engine.apply(r.state, seat, m.a));
        } catch (e) {
          if (e instanceof IllegalAction) { err('illegal', e.message); r.sendState(c); }
          else { console.error(`[${r.code}] apply error`, e); err('illegal', 'invalid action'); }
        }
        return;
      }
      case 'emote': {
        const seat = r.seatOf(c.client);
        if (seat === null || typeof m.e !== 'string' || m.e.length > 16) return;
        for (const o of r.conns) r.send(o, { t: 'emote', seat, e: m.e });
        return;
      }
    }
  }
}

function cleanName(n: unknown): string {
  const s = String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return s || 'Player';
}
