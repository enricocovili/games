import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { shuffle } from '../../core/rng';

/**
 * Lighthouse (Il Faro): an original co-op card game. Keepers play light cards
 * into the beams of ships caught in a storm; a ship docks when its beam is
 * bright enough and shows its own lamp colour. Storm cards push ships toward
 * the rocks or blow out lights at the end of every round.
 */

export type Lamp = 'w' | 'r' | 'y' | 'b';
export const LAMPS: Lamp[] = ['w', 'r', 'y', 'b'];
export const GOAL = 8;
export const MAX_WRECKS = 3;
export const TRACK = 3;

/** Light card codes: lamp + value + copy, e.g. "b5.2". */
export const lampOf = (c: string) => c[0] as Lamp;
export const valOf = (c: string) => parseInt(c.slice(1), 10);

export function lightDeck(): string[] {
  const out: string[] = [];
  for (const l of LAMPS) for (let v = 1; v <= 6; v++) for (let k = 1; k <= 3; k++) out.push(`${l}${v}.${k}`);
  return out;
}

export interface ShipSpec { id: string; lamp: Lamp; need: number }

/** Fixed, balanced fleet: every lamp gets an easy, a middling and a hard ship. */
export const SHIPS: ShipSpec[] = [
  { id: 'S1', lamp: 'w', need: 7 }, { id: 'S2', lamp: 'w', need: 10 }, { id: 'S3', lamp: 'w', need: 13 },
  { id: 'S4', lamp: 'r', need: 8 }, { id: 'S5', lamp: 'r', need: 11 }, { id: 'S6', lamp: 'r', need: 14 },
  { id: 'S7', lamp: 'y', need: 7 }, { id: 'S8', lamp: 'y', need: 9 }, { id: 'S9', lamp: 'y', need: 12 },
  { id: 'S10', lamp: 'b', need: 8 }, { id: 'S11', lamp: 'b', need: 10 }, { id: 'S12', lamp: 'b', need: 13 },
];

export interface Ship extends ShipSpec { rocks: number; beam: string[] }

/**
 * Storm cards: "C" calm, "W" wind on every ship, "Wr" wind on the red ships (etc.),
 * "G" gust (highest card of every beam goes out), "G1" squall (the single highest light on the table goes out).
 * Copies get a ".k" suffix.
 */
export type Difficulty = 'calm' | 'gale' | 'hurricane';
const STORM_MIX: Record<Difficulty, Record<string, number>> = {
  calm: { C: 3, W: 4, Ww: 1, Wr: 1, Wy: 1, Wb: 1, G: 1, G1: 2 },
  gale: { C: 2, W: 6, Ww: 1, Wr: 1, Wy: 1, Wb: 1, G: 2, G1: 1 },
  hurricane: { C: 1, W: 7, Ww: 1, Wr: 1, Wy: 1, Wb: 1, G: 2, G1: 1 },
};
export const stormKind = (code: string) => code.split('.')[0];

/** Larger crews face two or three flips a round, softened by extra calm cards. */
export const EXTRA_CALM: Record<number, number> = { 2: 0, 3: 4, 4: 6 };

export function stormDeck(d: Difficulty, players = 2): string[] {
  const mix = { ...STORM_MIX[d] };
  mix.C += EXTRA_CALM[players] ?? 0;
  const out: string[] = [];
  for (const [k, n] of Object.entries(mix)) for (let i = 1; i <= n; i++) out.push(`${k}.${i}`);
  return out;
}

export interface LighthouseOptions { difficulty: Difficulty }

export type LighthouseEvent =
  | { kind: 'play'; seat: Seat; card: string; ship: string }
  | { kind: 'give'; seat: Seat; card: string; to: Seat }
  | { kind: 'trade'; seat: Seat; cards: string[] }
  | { kind: 'pass'; seat: Seat }
  | { kind: 'dock'; ship: string }
  | { kind: 'wreck'; ship: string }
  | { kind: 'storm'; card: string; moved: string[]; blown: string[] };

export interface LighthouseState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  difficulty: Difficulty;
  handSize: number;
  deck: string[];
  hands: string[][];
  discard: string[];
  ships: (Ship | null)[];
  shipDeck: ShipSpec[];
  docked: string[];
  wrecked: string[];
  storm: string[];
  stormDiscard: string[];
  /** Storm cards flipped at the end of the latest round (n - 1 per round). */
  lastStorm: string[];
  /** Flips still to come in the current storm phase. */
  flips: number;
  turn: Seat;
  round: number;
  phase: 'play' | 'storm' | 'over';
  events: LighthouseEvent[];
  outcome: 'win' | 'wrecks' | 'dark' | null;
}

export interface LighthouseView {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  handSize: number;
  deckCount: number;
  discardCount: number;
  ships: (Ship | null)[];
  shipsLeft: number;
  docked: string[];
  wrecked: string[];
  stormLeft: number;
  lastStorm: string[];
  flips: number;
  turn: Seat;
  round: number;
  phase: LighthouseState['phase'];
  events: LighthouseEvent[];
  outcome: LighthouseState['outcome'];
  difficulty: Difficulty;
}

export type LighthouseAction =
  | { type: 'play'; card: string; ship: number }
  | { type: 'give'; card: string; to: Seat }
  | { type: 'trade'; cards: string[] }
  | { type: 'pass' };

export const beamTotal = (s: { beam: string[] }) => s.beam.reduce((a, c) => a + valOf(c), 0);
export const beamLit = (s: { beam: string[]; lamp: Lamp }) => s.beam.some((c) => lampOf(c) === s.lamp);
export const docks = (s: Ship) => beamTotal(s) >= s.need && beamLit(s);

/** The storm grows with the crew: one flip per round with 2 keepers, two with 3, three with 4. */
export const stormFlips = (n: number) => n - 1;

function revealShip(t: LighthouseState, slot: number) {
  const next = t.shipDeck.shift();
  t.ships[slot] = next ? { ...next, rocks: 0, beam: [] } : null;
}

function draw(t: LighthouseState, seat: Seat) {
  while (t.hands[seat].length < t.handSize && t.deck.length) t.hands[seat].push(t.deck.pop()!);
}

function endTurn(t: LighthouseState, seat: Seat) {
  draw(t, seat);
  if (t.docked.length >= GOAL) { t.phase = 'over'; t.outcome = 'win'; return; }
  if (seat === t.n - 1) { t.phase = 'storm'; t.flips = stormFlips(t.n); t.lastStorm = []; }
  else t.turn = seat + 1;
}

export const lighthouse: GameEngine<LighthouseState, LighthouseAction, LighthouseView, LighthouseOptions> = {
  id: 'lighthouse',
  counts: [2, 3, 4],
  coop: true,
  defaultOptions: () => ({ difficulty: 'gale' }),

  setup({ players, seed, options }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const difficulty: Difficulty = options?.difficulty && STORM_MIX[options.difficulty] ? options.difficulty : 'gale';
    let rng = seed >>> 0;
    let deck: string[], shipDeck: ShipSpec[], storm: string[];
    [deck, rng] = shuffle(lightDeck(), rng);
    [shipDeck, rng] = shuffle(SHIPS, rng);
    [storm, rng] = shuffle(stormDeck(difficulty, n), rng);
    const handSize = n === 2 ? 5 : 4;
    const hands: string[][] = Array.from({ length: n }, () => []);
    for (let r = 0; r < handSize; r++) for (let p = 0; p < n; p++) hands[p].push(deck.pop()!);
    const t: LighthouseState = {
      n, players, rng, difficulty, handSize, deck, hands, discard: [],
      ships: [null, null, null], shipDeck: shipDeck.map((x) => ({ ...x })), docked: [], wrecked: [],
      storm, stormDiscard: [], lastStorm: [], flips: 0, turn: 0, round: 1, phase: 'play', events: [], outcome: null,
    };
    for (let i = 0; i < 3; i++) revealShip(t, i);
    return t;
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const hand = s.hands[seat];
    const t = structuredClone(s);
    t.events = [];
    if (a.type === 'play') {
      if (!hand.includes(a.card)) throw new IllegalAction('card not in hand');
      const ship = t.ships[a.ship];
      if (!ship) throw new IllegalAction('no ship there');
      t.hands[seat] = hand.filter((c) => c !== a.card);
      ship.beam.push(a.card);
      t.events.push({ kind: 'play', seat, card: a.card, ship: ship.id });
      if (docks(ship)) {
        t.discard.push(...ship.beam);
        t.docked.push(ship.id);
        t.events.push({ kind: 'dock', ship: ship.id });
        revealShip(t, a.ship);
      }
    } else if (a.type === 'give') {
      if (!hand.includes(a.card)) throw new IllegalAction('card not in hand');
      if (a.to === seat || !(a.to >= 0 && a.to < t.n)) throw new IllegalAction('bad teammate');
      t.hands[seat] = hand.filter((c) => c !== a.card);
      t.hands[a.to].push(a.card);
      t.events.push({ kind: 'give', seat, card: a.card, to: a.to });
    } else if (a.type === 'trade') {
      const cs = a.cards;
      if (!Array.isArray(cs) || cs.length !== 2 || cs[0] === cs[1] || !cs.every((c) => hand.includes(c))) throw new IllegalAction('pick two cards from your hand');
      if (!t.deck.length) throw new IllegalAction('the deck is empty');
      t.hands[seat] = hand.filter((c) => !cs.includes(c));
      t.discard.push(...cs);
      t.hands[seat].push(t.deck.pop()!);
      t.events.push({ kind: 'trade', seat, cards: cs.slice() });
    } else if (a.type === 'pass') {
      if (hand.length) throw new IllegalAction('you must act');
      t.events.push({ kind: 'pass', seat });
    } else throw new IllegalAction('bad action');
    endTurn(t, seat);
    return t;
  },

  pending: (s) => (s.phase === 'storm' ? { delay: 1100 } : null),

  step(s) {
    if (s.phase !== 'storm') return s;
    const t = structuredClone(s);
    if (!t.lastStorm.length) t.events = [];
    if (!t.storm.length) {
      [t.storm, t.rng] = shuffle(t.stormDiscard, t.rng);
      t.stormDiscard = [];
    }
    const card = t.storm.pop()!;
    t.stormDiscard.push(card);
    t.lastStorm.push(card);
    t.flips--;
    const k = stormKind(card);
    const moved: string[] = [], blown: string[] = [];
    const wrecks: string[] = [];
    if (k[0] === 'W') {
      const lamp = k.length > 1 ? (k[1] as Lamp) : null;
      t.ships.forEach((sh, i) => {
        if (!sh || (lamp && sh.lamp !== lamp)) return;
        sh.rocks++;
        moved.push(sh.id);
        if (sh.rocks >= TRACK) {
          t.discard.push(...sh.beam);
          t.wrecked.push(sh.id);
          wrecks.push(sh.id);
          revealShip(t, i);
        }
      });
    } else if (k === 'G') {
      for (const sh of t.ships) {
        if (!sh || !sh.beam.length) continue;
        const hi = highest(sh.beam);
        sh.beam = sh.beam.filter((c) => c !== hi);
        t.discard.push(hi);
        blown.push(hi);
      }
    } else if (k === 'G1') {
      let best: { sh: Ship; c: string } | null = null;
      for (const sh of t.ships) {
        if (!sh || !sh.beam.length) continue;
        const hi = highest(sh.beam);
        if (!best || valOf(hi) > valOf(best.c) || (valOf(hi) === valOf(best.c) && sh.rocks > best.sh.rocks)) best = { sh, c: hi };
      }
      if (best) {
        best.sh.beam = best.sh.beam.filter((c) => c !== best!.c);
        t.discard.push(best.c);
        blown.push(best.c);
      }
    }
    t.events.push({ kind: 'storm', card, moved, blown });
    for (const w of wrecks) t.events.push({ kind: 'wreck', ship: w });
    if (t.wrecked.length >= MAX_WRECKS) { t.phase = 'over'; t.outcome = 'wrecks'; return t; }
    if (!t.deck.length || t.ships.every((x) => !x)) { t.phase = 'over'; t.outcome = 'dark'; return t; }
    if (t.flips > 0) return t;
    t.round++;
    t.turn = 0;
    t.phase = 'play';
    return t;
  },

  view(s, seat) {
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: seat >= 0 ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      handSize: s.handSize,
      deckCount: s.deck.length,
      discardCount: s.discard.length,
      ships: structuredClone(s.ships),
      shipsLeft: s.shipDeck.length,
      docked: s.docked.slice(),
      wrecked: s.wrecked.slice(),
      stormLeft: s.storm.length,
      lastStorm: s.lastStorm.slice(),
      flips: s.flips,
      turn: s.turn,
      round: s.round,
      phase: s.phase,
      // a gift is public, but the card given stays private to giver and receiver
      events: s.events.map((e) => (e.kind === 'give' && seat !== e.seat && seat !== e.to ? { ...e, card: '' } : e)),
      outcome: s.outcome,
      difficulty: s.difficulty,
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const win = s.outcome === 'win';
    return {
      winners: win ? Array.from({ length: s.n }, (_, i) => i) : [],
      coopWin: win,
      detail: { docked: s.docked.length, wrecked: s.wrecked.length },
    };
  },

  bot(v, seat, rand) {
    return chooseAction(v, seat, rand);
  },
};

function highest(beam: string[]): string {
  return beam.reduce((b, c) => (valOf(c) > valOf(b) ? c : b));
}

/* ------------------------------------------------------------------ bot */

/** Greedy keeper: dock what can be docked (most endangered first), otherwise build the beam that needs it most. */
export function chooseAction(v: LighthouseView, seat: Seat, rand: () => number): LighthouseAction {
  const hand = v.hand;
  if (!hand.length) return { type: 'pass' };
  const turnsLeftThisRound = v.n - 1 - seat; // teammates still to play before the storm
  let best: { score: number; a: LighthouseAction } | null = null;
  const consider = (score: number, a: LighthouseAction) => {
    score += rand() * 0.01;
    if (!best || score > best.score) best = { score, a };
  };

  v.ships.forEach((sh, i) => {
    if (!sh) return;
    const total = beamTotal(sh);
    const lit = beamLit(sh);
    const missing = Math.max(0, sh.need - total);
    for (const c of hand) {
      const val = valOf(c);
      const match = lampOf(c) === sh.lamp;
      const nt = total + val;
      if (nt >= sh.need && (lit || match)) {
        // docks now: prefer endangered ships and minimal waste
        consider(100 + sh.rocks * 12 - (nt - sh.need) * 1.5 + (match ? 0 : 1), { type: 'play', card: c, ship: i });
        continue;
      }
      const useful = Math.min(val, missing);
      const waste = val - useful;
      let score = useful * 1.6 - waste * 1.2;
      if (!lit && match) score += 5;
      if (!lit && !match && nt >= sh.need) score -= 3; // bright but still dark: someone must add its colour
      // after this card, how much is still missing?
      const after = Math.max(0, sh.need - nt) + (lit || match ? 0 : 1);
      // ships near the rocks deserve help only if they can still be saved this round
      if (sh.rocks === TRACK - 1) score += turnsLeftThisRound > 0 && after <= 6 * turnsLeftThisRound ? 4 : -6;
      else score += sh.rocks * 1.5;
      // a big card is a juicy target for gusts
      if (after > 0) score -= val >= 5 ? 1 : 0;
      score -= after * 0.15;
      consider(score, { type: 'play', card: c, ship: i });
    }
  });

  // trade the two least useful cards when nothing helps
  if (v.deckCount > 6 && hand.length >= 2) {
    const shipLamps = new Set(v.ships.filter((x): x is Ship => !!x && !beamLit(x)).map((x) => x.lamp));
    const keep = (c: string) => (shipLamps.has(lampOf(c)) ? 10 : 0) + valOf(c);
    const worst = hand.slice().sort((a, b) => keep(a) - keep(b)).slice(0, 2);
    consider(worst.every((c) => !shipLamps.has(lampOf(c))) ? 1.5 : -5, { type: 'trade', cards: worst });
  }
  // no good play and no trade left: pass a lamp the board needs to the teammate with the thinnest hand
  const b = best as { score: number; a: LighthouseAction } | null;
  if ((!b || b.score < 0) && v.n > 1) {
    const mates = v.handCounts.map((n, s) => ({ n, s })).filter((x) => x.s !== seat).sort((x, y) => x.n - y.n);
    const needLamps = new Set(v.ships.filter((x): x is Ship => !!x && !beamLit(x)).map((x) => x.lamp));
    const gift = hand.find((c) => needLamps.has(lampOf(c))) ?? hand.slice().sort((x, y) => valOf(x) - valOf(y))[0];
    if (mates[0].n < v.handSize) return { type: 'give', card: gift, to: mates[0].s };
  }
  return b!.a;
}
