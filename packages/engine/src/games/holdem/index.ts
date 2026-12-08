import { GameEngine, GameResult, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { frenchDeck, FR_RANKS } from '../../core/cards';
import { shuffle } from '../../core/rng';

/* ------------------------------------------------------------------ constants */

export const START_STACK = 1000;
export const HANDS_PER_LEVEL = 8;
export const blindsFor = (handNo: number) => {
  const level = Math.floor((handNo - 1) / HANDS_PER_LEVEL);
  return { sb: 10 * 2 ** level, bb: 20 * 2 ** level, level };
};

/** Hand categories, index = category in the score. */
export const HAND_CATS = ['high', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush'] as const;
export type HandCat = (typeof HAND_CATS)[number];

/* ------------------------------------------------------------------ types */

export type HoldemAction = { t: 'fold' } | { t: 'check' } | { t: 'call' } | { t: 'raise'; to: number };

export type LastKind = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin' | 'sb' | 'bb';
export interface LastAct { k: LastKind; amt: number }

export interface PotResult {
  amount: number;
  winners: Seat[];
  /** Category index of the winning hand (null when won without showdown). */
  cat: number | null;
  /** Uncalled chips given back to their owner. */
  returned?: boolean;
}

export interface HandSummary {
  showdown: boolean;
  pots: PotResult[];
  /** Chips collected per seat this hand (returned uncalled chips excluded). */
  won: number[];
  /** Hand category per seat for the hands shown at showdown (else null). */
  cats: (number | null)[];
  /** The best five cards of each pot winner (showdown only). */
  best: Record<number, string[]>;
  busted: Seat[];
}

export type Phase = 'bet' | 'deal' | 'show' | 'over';

export interface HoldemState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  handNo: number;
  sb: number;
  bb: number;
  button: Seat;
  sbSeat: Seat;
  bbSeat: Seat;
  stacks: number[];
  deck: string[];
  holes: string[][]; // [] when not dealt in
  board: string[];
  inHand: boolean[]; // dealt into this hand
  folded: boolean[];
  allIn: boolean[];
  revealed: boolean[];
  bet: number[]; // this street
  contrib: number[]; // whole hand
  street: number; // 0 preflop, 1 flop, 2 turn, 3 river
  curBet: number;
  minRaise: number;
  acted: boolean[];
  faced: number[];
  turn: Seat; // -1 when nobody
  phase: Phase;
  last: (LastAct | null)[];
  summary: HandSummary | null;
  startStacks: number[];
  bustOrder: Seat[][]; // groups busted in the same hand, best place first inside a group
  places: number[] | null;
}

export interface Legal {
  toCall: number;
  canCheck: boolean;
  canRaise: boolean;
  minTo: number;
  maxTo: number;
}

/** Betting structure: no-limit (raise up to your stack) or pot-limit (raise up to the pot after your call). */
export type BetLimit = 'nl' | 'pl';

/**
 * What makes a community-card poker game: Hold'em and Omaha share blinds, betting rounds, side pots,
 * showdown and elimination, and differ only in these.
 */
export interface PokerVariant {
  id: string;
  /** Hole cards dealt to each player. */
  holeCards: number;
  limit: BetLimit;
  /** Score of a player's best hand (higher is better, category = score >> 20). */
  score(hole: string[], board: string[]): number;
  /** The five cards forming that hand (for highlighting). */
  best(hole: string[], board: string[]): string[];
  bot(v: HoldemView, seat: Seat, rand: () => number): HoldemAction;
}

export interface HoldemView {
  n: number;
  me: Seat;
  names: string[];
  handNo: number;
  sb: number;
  bb: number;
  level: number;
  /** Hands left before the blinds double (including the current one). */
  levelLeft: number;
  button: Seat;
  sbSeat: Seat;
  bbSeat: Seat;
  stacks: number[];
  bets: number[];
  /** Chips already collected into the middle (not counting current street bets). */
  pot: number;
  inHand: boolean[];
  folded: boolean[];
  allIn: boolean[];
  out: boolean[];
  /** Hole cards: mine, and revealed ones (null = hidden or not dealt). */
  holes: (string[] | null)[];
  board: string[];
  street: number;
  phase: Phase;
  turn: Seat;
  curBet: number;
  minRaise: number;
  /** My legal options, only when it is my turn. */
  legal: Legal | null;
  last: (LastAct | null)[];
  summary: HandSummary | null;
  places: number[] | null;
}

/* ------------------------------------------------------------------ evaluator */

const RANK_VAL: Record<string, number> = {};
FR_RANKS.forEach((r, i) => (RANK_VAL[r] = i === 0 ? 14 : i + 1));
const SUIT_IDX: Record<string, number> = { h: 0, d: 1, c: 2, s: 3 };

/** Card code -> int 0..51: (rank-2)*4 + suit. */
export const cardInt = (c: string) => (RANK_VAL[c[0]] - 2) * 4 + SUIT_IDX[c[1]];

const rc = new Int8Array(15);
const scnt = new Int8Array(4);
const smask = new Int32Array(4);

function straightHigh(m: number): number {
  if (m & (1 << 14)) m |= 2;
  for (let h = 14; h >= 5; h--) if (((m >> (h - 4)) & 31) === 31) return h;
  return 0;
}

function topBits(m: number, k: number, out: number[]) {
  for (let r = 14; r >= 2 && out.length < k; r--) if (m & (1 << r)) out.push(r);
}

/** Score of the best 5-card hand among 5..7 card ints. Higher is better. category = score >> 20. */
export function evalInts(cs: ArrayLike<number>, len = cs.length): number {
  rc.fill(0); scnt.fill(0); smask.fill(0);
  let mask = 0;
  for (let k = 0; k < len; k++) {
    const c = cs[k];
    const r = (c >> 2) + 2, s = c & 3;
    rc[r]++; scnt[s]++; smask[s] |= 1 << r; mask |= 1 << r;
  }
  let fs = -1;
  for (let s = 0; s < 4; s++) {
    if (scnt[s] >= 5) {
      fs = s;
      const sf = straightHigh(smask[s]);
      if (sf) return (8 << 20) | (sf << 16);
    }
  }
  let quad = 0, t1 = 0, t2 = 0, p1 = 0, p2 = 0;
  for (let r = 14; r >= 2; r--) {
    const k = rc[r];
    if (k === 4) quad = r;
    else if (k === 3) { if (!t1) t1 = r; else if (!t2) t2 = r; }
    else if (k === 2) { if (!p1) p1 = r; else if (!p2) p2 = r; }
  }
  const kick = (excl: number, k: number) => {
    const out: number[] = [];
    topBits(mask & ~excl, k, out);
    return out;
  };
  if (quad) {
    const [k] = kick(1 << quad, 1);
    return (7 << 20) | (quad << 16) | ((k ?? 0) << 12);
  }
  if (t1 && (t2 || p1)) return (6 << 20) | (t1 << 16) | (Math.max(t2, p1) << 12);
  if (fs >= 0) {
    const out: number[] = [];
    topBits(smask[fs], 5, out);
    return (5 << 20) | (out[0] << 16) | (out[1] << 12) | (out[2] << 8) | (out[3] << 4) | out[4];
  }
  const st = straightHigh(mask);
  if (st) return (4 << 20) | (st << 16);
  if (t1) {
    const k = kick(1 << t1, 2);
    return (3 << 20) | (t1 << 16) | (k[0] << 12) | (k[1] << 8);
  }
  if (p1 && p2) {
    const [k] = kick((1 << p1) | (1 << p2), 1);
    return (2 << 20) | (p1 << 16) | (p2 << 12) | ((k ?? 0) << 8);
  }
  if (p1) {
    const k = kick(1 << p1, 3);
    return (1 << 20) | (p1 << 16) | ((k[0] ?? 0) << 12) | ((k[1] ?? 0) << 8) | ((k[2] ?? 0) << 4);
  }
  const k = kick(0, 5);
  return (k[0] << 16) | (k[1] << 12) | (k[2] << 8) | (k[3] << 4) | (k[4] ?? 0);
}

/** Score of the best 5-card hand among card codes. */
export const evalCards = (cards: string[]) => evalInts(cards.map(cardInt));
export const handCat = (score: number) => score >> 20;

/** The five cards forming the best hand (for highlighting). */
export function bestFive(cards: string[]): string[] {
  const ints = cards.map(cardInt);
  const target = evalInts(ints);
  const n = ints.length;
  if (n <= 5) return cards.slice();
  const sub = [0, 0, 0, 0, 0];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
    for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
      sub[0] = ints[a]; sub[1] = ints[b]; sub[2] = ints[c]; sub[3] = ints[d]; sub[4] = ints[e];
      if (evalInts(sub, 5) === target) return [cards[a], cards[b], cards[c], cards[d], cards[e]];
    }
  return cards.slice(0, 5);
}

/* ------------------------------------------------------------------ pots */

export interface Pot { amount: number; eligible: Seat[] }

/** Main + side pots from total contributions; eligible = non-folded contributors at that level. */
export function buildPots(contrib: number[], folded: boolean[]): Pot[] {
  const live = contrib.map((_, i) => i).filter((i) => !folded[i] && contrib[i] > 0);
  const levels = [...new Set(live.map((i) => contrib[i]))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const c of contrib) amount += Math.max(0, Math.min(c, L) - prev);
    const eligible = live.filter((i) => contrib[i] >= L);
    if (amount > 0) pots.push({ amount, eligible });
    prev = L;
  }
  // chips above the highest live level (should not happen) go to the last pot
  let extra = 0;
  for (const c of contrib) extra += Math.max(0, c - prev);
  if (extra > 0 && pots.length) pots[pots.length - 1].amount += extra;
  return pots;
}

/** Split `amount` among winners; odd chips go one by one starting left of the button. */
export function splitPot(amount: number, winners: Seat[], button: Seat, n: number): number[] {
  const out = new Array(n).fill(0);
  const order = winners.slice().sort((a, b) => ((a - button - 1 + n) % n) - ((b - button - 1 + n) % n));
  const share = Math.floor(amount / order.length);
  let rest = amount - share * order.length;
  for (const w of order) {
    out[w] += share;
    if (rest > 0) { out[w]++; rest--; }
  }
  return out;
}

/* ------------------------------------------------------------------ helpers */

const live = (s: HoldemState) => s.folded.map((_, i) => i).filter((i) => s.inHand[i] && !s.folded[i]);
const able = (s: HoldemState) => live(s).filter((i) => !s.allIn[i]);

function nextAlive(s: HoldemState, from: Seat): Seat {
  for (let k = 1; k <= s.n; k++) {
    const i = (from + k) % s.n;
    if (s.stacks[i] > 0) return i;
  }
  return from;
}

function post(s: HoldemState, seat: Seat, amount: number) {
  const pay = Math.min(amount, s.stacks[seat]);
  s.stacks[seat] -= pay;
  s.bet[seat] += pay;
  s.contrib[seat] += pay;
  if (s.stacks[seat] === 0) s.allIn[seat] = true;
  return pay;
}

/** Raise-to cap under pot-limit: the current bet plus the whole pot after calling it. */
export function potLimitMax(s: HoldemState, seat: Seat): number {
  const pot = s.contrib.reduce((a, b) => a + b, 0);
  return s.curBet + pot + (s.curBet - s.bet[seat]);
}

export function legalFor(s: HoldemState, seat: Seat, limit: BetLimit = 'nl'): Legal | null {
  if (s.phase !== 'bet' || s.turn !== seat) return null;
  const toCall = Math.max(0, Math.min(s.curBet - s.bet[seat], s.stacks[seat]));
  const canCheck = s.bet[seat] >= s.curBet;
  const othersAble = able(s).some((i) => i !== seat);
  const allInTo = s.bet[seat] + s.stacks[seat];
  const maxTo = limit === 'pl' ? Math.min(allInTo, Math.max(potLimitMax(s, seat), s.curBet + s.minRaise)) : allInTo;
  const reopened = !s.acted[seat] || s.curBet - s.faced[seat] >= s.minRaise;
  const canRaise = othersAble && reopened && maxTo > s.curBet;
  const minTo = Math.min(s.curBet + s.minRaise, maxTo);
  return { toCall, canCheck, canRaise, minTo: canRaise ? minTo : 0, maxTo: canRaise ? maxTo : 0 };
}

function startHand(s: HoldemState, first: boolean, V: PokerVariant) {
  s.handNo++;
  const { sb, bb } = blindsFor(s.handNo);
  s.sb = sb; s.bb = bb;
  const n = s.n;
  s.startStacks = s.stacks.slice();
  s.inHand = s.stacks.map((x) => x > 0);
  s.folded = new Array(n).fill(false);
  s.allIn = new Array(n).fill(false);
  s.revealed = new Array(n).fill(false);
  s.bet = new Array(n).fill(0);
  s.contrib = new Array(n).fill(0);
  s.acted = new Array(n).fill(false);
  s.faced = new Array(n).fill(0);
  s.last = new Array(n).fill(null);
  s.board = [];
  s.summary = null;
  s.street = 0;
  if (!first) s.button = nextAlive(s, s.button);
  const alive = s.inHand.filter(Boolean).length;
  if (alive === 2) {
    s.sbSeat = s.button;
    s.bbSeat = nextAlive(s, s.button);
  } else {
    s.sbSeat = nextAlive(s, s.button);
    s.bbSeat = nextAlive(s, s.sbSeat);
  }
  const [deck, rng] = shuffle(frenchDeck(1, 0), s.rng);
  s.rng = rng;
  s.holes = Array.from({ length: n }, () => [] as string[]);
  for (let r = 0; r < V.holeCards; r++) {
    for (let k = 1; k <= n; k++) {
      const i = (s.button + k) % n;
      if (s.inHand[i]) s.holes[i].push(deck.pop()!);
    }
  }
  s.deck = deck;
  s.last[s.sbSeat] = { k: 'sb', amt: post(s, s.sbSeat, sb) };
  s.last[s.bbSeat] = { k: 'bb', amt: post(s, s.bbSeat, bb) };
  s.curBet = bb;
  s.minRaise = bb;
  s.turn = s.bbSeat;
  proceed(s, V);
}

/** After an action (or at a street start): next player, end of round, or end of hand. */
function proceed(s: HoldemState, V: PokerVariant) {
  const L = live(s);
  if (L.length === 1) return finishUncontested(s, L[0]);
  const A = able(s);
  const maxBet = Math.max(...L.map((i) => s.bet[i]));
  const done = A.every((i) => s.acted[i] && s.bet[i] === s.curBet) || (A.length <= 1 && A.every((i) => s.bet[i] >= maxBet));
  if (!done) {
    for (let k = 1; k <= s.n; k++) {
      const i = (s.turn + k) % s.n;
      if (A.includes(i) && !(s.acted[i] && s.bet[i] === s.curBet)) {
        s.turn = i;
        s.phase = 'bet';
        return;
      }
    }
  }
  s.turn = -1;
  if (A.length <= 1) for (const i of L) s.revealed[i] = true; // all-in: hands are tabled
  if (s.street === 3) return showdown(s, V);
  s.phase = 'deal';
}

function nextStreet(s: HoldemState, V: PokerVariant) {
  s.bet = new Array(s.n).fill(0);
  s.street++;
  const k = s.street === 1 ? 3 : 1;
  for (let i = 0; i < k; i++) s.board.push(s.deck.pop()!);
  s.curBet = 0;
  s.minRaise = s.bb;
  s.acted = new Array(s.n).fill(false);
  s.faced = new Array(s.n).fill(0);
  s.last = s.last.map((l, i) => (s.folded[i] || s.allIn[i] ? l : null));
  s.turn = s.button;
  proceed(s, V);
}

function finishUncontested(s: HoldemState, w: Seat) {
  const total = s.contrib.reduce((a, b) => a + b, 0);
  s.stacks[w] += total;
  // the part of the last bet nobody called just goes back
  const uncalled = Math.max(0, s.contrib[w] - Math.max(0, ...s.contrib.filter((_, i) => i !== w)));
  const won = new Array(s.n).fill(0);
  won[w] = total - uncalled;
  s.bet = new Array(s.n).fill(0);
  s.turn = -1;
  const pots: PotResult[] = [{ amount: total - uncalled, winners: [w], cat: null }];
  if (uncalled > 0) pots.push({ amount: uncalled, winners: [w], cat: null, returned: true });
  s.summary = {
    showdown: false, pots, won,
    cats: new Array(s.n).fill(null), best: {}, busted: [],
  };
  endHand(s);
}

function showdown(s: HoldemState, V: PokerVariant) {
  s.bet = new Array(s.n).fill(0);
  const L = live(s);
  for (const i of L) s.revealed[i] = true;
  const scores = s.holes.map((h, i) => (L.includes(i) ? V.score(h, s.board) : -1));
  const pots = buildPots(s.contrib, s.folded);
  const gain = new Array(s.n).fill(0);
  const results: PotResult[] = [];
  const best: Record<number, string[]> = {};
  for (const p of pots) {
    if (p.eligible.length === 1) {
      gain[p.eligible[0]] += p.amount;
      results.push({ amount: p.amount, winners: p.eligible, cat: null, returned: true });
      continue;
    }
    const top = Math.max(...p.eligible.map((i) => scores[i]));
    const winners = p.eligible.filter((i) => scores[i] === top);
    const share = splitPot(p.amount, winners, s.button, s.n);
    share.forEach((x, i) => (gain[i] += x));
    results.push({ amount: p.amount, winners, cat: handCat(top) });
    for (const w of winners) if (!best[w]) best[w] = V.best(s.holes[w], s.board);
  }
  for (let i = 0; i < s.n; i++) s.stacks[i] += gain[i];
  // merge returned chips into "won" net
  const won = gain.map((g, i) => {
    const ret = results.filter((r) => r.returned && r.winners[0] === i).reduce((a, r) => a + r.amount, 0);
    return g - ret;
  });
  s.turn = -1;
  s.summary = {
    showdown: true, pots: results, won,
    cats: scores.map((x) => (x >= 0 ? handCat(x) : null)), best, busted: [],
  };
  endHand(s);
}

function endHand(s: HoldemState) {
  const busted = s.inHand.map((d, i) => (d && s.stacks[i] === 0 ? i : -1)).filter((i) => i >= 0);
  if (busted.length) {
    busted.sort((a, b) => s.startStacks[b] - s.startStacks[a]);
    s.bustOrder.push(busted);
  }
  s.summary!.busted = busted;
  s.phase = 'show';
}

function matchOver(s: HoldemState): boolean {
  const alive = s.stacks.filter((x) => x > 0).length;
  if (alive <= 1) return true;
  const humans = s.players.map((p, i) => (p.bot ? -1 : i)).filter((i) => i >= 0);
  return humans.length > 0 && humans.every((i) => s.stacks[i] === 0);
}

function computePlaces(s: HoldemState): number[] {
  const places = new Array(s.n).fill(0);
  const alive = s.stacks.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0).sort((a, b) => s.stacks[b] - s.stacks[a] || a - b);
  let p = 1;
  for (const i of alive) places[i] = p++;
  for (let g = s.bustOrder.length - 1; g >= 0; g--) for (const i of s.bustOrder[g]) places[i] = p++;
  return places;
}

/* ------------------------------------------------------------------ engine */

export type PokerEngine = GameEngine<HoldemState, HoldemAction, HoldemView, {}>;

/** Builds the tournament engine for a variant (same state, actions and view for every variant). */
export function makePoker(V: PokerVariant): PokerEngine {
  return {
    id: V.id,
    counts: [2, 3, 4, 5, 6, 7, 8, 9],
    coop: false,
    defaultOptions: () => ({}),

    setup({ players, seed }) {
      const n = players.length;
      if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
      const button = (seed >>> 0) % n;
      const s: HoldemState = {
        n, players, rng: seed >>> 0, handNo: 0, sb: 10, bb: 20, button, sbSeat: 0, bbSeat: 0,
        stacks: new Array(n).fill(START_STACK), deck: [], holes: [], board: [],
        inHand: [], folded: [], allIn: [], revealed: [], bet: [], contrib: [], street: 0,
        curBet: 0, minRaise: 0, acted: [], faced: [], turn: -1, phase: 'bet', last: [],
        summary: null, startStacks: [], bustOrder: [], places: null,
      };
      startHand(s, true, V);
      return s;
    },

    toAct: (s) => (s.phase === 'bet' && s.turn >= 0 ? [s.turn] : []),

    apply(s, seat, a) {
      if (s.phase !== 'bet') throw new IllegalAction('not betting');
      if (seat !== s.turn) throw new IllegalAction('not your turn');
      const L = legalFor(s, seat, V.limit)!;
      if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
      const t = structuredClone(s);
      switch (a.t) {
        case 'fold':
          t.folded[seat] = true;
          t.last[seat] = { k: 'fold', amt: 0 };
          break;
        case 'check':
          if (!L.canCheck) throw new IllegalAction('cannot check');
          t.last[seat] = { k: 'check', amt: 0 };
          break;
        case 'call': {
          if (L.canCheck) throw new IllegalAction('nothing to call');
          post(t, seat, L.toCall);
          t.last[seat] = { k: t.allIn[seat] ? 'allin' : 'call', amt: t.bet[seat] };
          break;
        }
        case 'raise': {
          const to = a.to;
          if (!L.canRaise) throw new IllegalAction('cannot raise');
          if (typeof to !== 'number' || !Number.isInteger(to)) throw new IllegalAction('bad amount');
          if (to < L.minTo || to > L.maxTo) throw new IllegalAction(`raise must be between ${L.minTo} and ${L.maxTo}`);
          const wasBet = t.curBet === 0;
          post(t, seat, to - t.bet[seat]);
          if (to - t.curBet >= t.minRaise) t.minRaise = to - t.curBet;
          t.curBet = to;
          t.last[seat] = { k: t.allIn[seat] ? 'allin' : wasBet ? 'bet' : 'raise', amt: to };
          break;
        }
        default:
          throw new IllegalAction('unknown action');
      }
      t.acted[seat] = true;
      t.faced[seat] = t.curBet;
      proceed(t, V);
      return t;
    },

    pending(s) {
      if (s.phase === 'deal') return { delay: able(s).length <= 1 ? 1300 : 700 };
      if (s.phase === 'show') return { delay: s.summary?.showdown ? 4500 : 3000 };
      return null;
    },

    step(s) {
      if (s.phase !== 'deal' && s.phase !== 'show') return s;
      const t = structuredClone(s);
      if (t.phase === 'deal') nextStreet(t, V);
      else if (matchOver(t)) {
        t.phase = 'over';
        t.places = computePlaces(t);
      } else startHand(t, false, V);
      return t;
    },

    view(s, seat) {
      const { level } = blindsFor(s.handNo);
      const collected = s.contrib.reduce((a, b) => a + b, 0) - s.bet.reduce((a, b) => a + b, 0);
      return {
        n: s.n,
        me: seat,
        names: s.players.map((p) => p.name),
        handNo: s.handNo,
        sb: s.sb,
        bb: s.bb,
        level,
        levelLeft: HANDS_PER_LEVEL - ((s.handNo - 1) % HANDS_PER_LEVEL),
        button: s.button,
        sbSeat: s.sbSeat,
        bbSeat: s.bbSeat,
        stacks: s.stacks.slice(),
        bets: s.bet.slice(),
        pot: collected,
        inHand: s.inHand.slice(),
        folded: s.folded.slice(),
        allIn: s.allIn.slice(),
        out: s.stacks.map((x, i) => x === 0 && (!s.inHand[i] || s.phase === 'show' || s.phase === 'over')),
        holes: s.holes.map((h, i) => (h.length && ((i === seat) || (s.revealed[i] && !s.folded[i])) ? h.slice() : null)),
        board: s.board.slice(),
        street: s.street,
        phase: s.phase,
        turn: s.turn,
        curBet: s.curBet,
        minRaise: s.minRaise,
        legal: seat >= 0 ? legalFor(s, seat, V.limit) : null,
        last: s.last.map((l) => (l ? { ...l } : null)),
        summary: s.summary ? structuredClone(s.summary) : null,
        places: s.places ? s.places.slice() : null,
      };
    },

    result(s): GameResult | null {
      if (s.phase !== 'over' || !s.places) return null;
      const places = s.places;
      const winner = places.indexOf(1);
      const detail: Record<string, number> = { hands: s.handNo };
      places.forEach((p, i) => (detail[`place${i}`] = p));
      return { winners: [winner], scores: s.stacks.slice(), detail };
    },

    bot: (v, seat, rand) => V.bot(v, seat, rand),
  };
}

/* ------------------------------------------------------------------ bot */

/** Chen formula score for two hole cards (roughly -1 .. 20). */
export function chen(hole: string[]): number {
  const v = hole.map((c) => RANK_VAL[c[0]]).sort((a, b) => b - a);
  const base = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  let sc = base(v[0]);
  if (v[0] === v[1]) return Math.max(5, Math.ceil(sc * 2));
  if (hole[0][1] === hole[1][1]) sc += 2;
  const gap = v[0] - v[1] - 1;
  sc -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && v[0] < 12) sc += 1;
  return Math.ceil(sc);
}

/** Monte-Carlo win probability (ties shared) against `opps` random hands. */
export function equity(hole: string[], board: string[], opps: number, samples: number, rand: () => number): number {
  const known = new Set([...hole, ...board].map(cardInt));
  const rest: number[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) rest.push(c);
  const need = 5 - board.length;
  const mine = new Array(7).fill(0);
  hole.forEach((c, i) => (mine[i] = cardInt(c)));
  board.forEach((c, i) => (mine[2 + i] = cardInt(c)));
  const opp = new Array(7).fill(0);
  let total = 0;
  const draw = need + 2 * opps;
  for (let it = 0; it < samples; it++) {
    for (let k = 0; k < draw; k++) {
      const j = k + Math.floor(rand() * (rest.length - k));
      const tmp = rest[k]; rest[k] = rest[j]; rest[j] = tmp;
    }
    for (let k = 0; k < need; k++) mine[2 + board.length + k] = rest[k];
    const my = evalInts(mine, 7);
    for (let k = 2; k < 7; k++) opp[k] = mine[k];
    let best = 0, ties = 0, lost = false;
    for (let o = 0; o < opps; o++) {
      opp[0] = rest[need + 2 * o]; opp[1] = rest[need + 2 * o + 1];
      const sc = evalInts(opp, 7);
      if (sc > my) { lost = true; break; }
      if (sc === my) ties++;
      if (sc > best) best = sc;
    }
    if (!lost) total += 1 / (ties + 1);
  }
  return total / samples;
}

/** What the shared poker bot needs to know about a variant's hands. */
export interface BotCfg {
  /** Pre-flop strength on the Chen scale (AA 20, KK 16, AKs 12, 72o about 0). */
  pre(hole: string[]): number;
  /** Win probability (ties shared) against `opps` random hands. */
  equity(hole: string[], board: string[], opps: number, samples: number, rand: () => number): number;
  /** Monte-Carlo budget for a nominal Hold'em sample count. */
  samples(n: number): number;
}

/** Equity-driven tournament bot shared by the poker variants. */
export const pokerBot = (cfg: BotCfg) => (v: HoldemView, seat: Seat, rand: () => number): HoldemAction => {
  const L = v.legal;
  if (!L) return { t: 'fold' };
  const hole = v.holes[seat]!;
  const bb = v.bb;
  const stack = v.stacks[seat];
  const myBet = v.bets[seat];
  const eff = stack + myBet;
  const potNow = v.pot + v.bets.reduce((a, b) => a + b, 0);
  const opps = v.folded.filter((f, i) => i !== seat && v.inHand[i] && !f).length;
  const passive = (): HoldemAction => (L.canCheck ? { t: 'check' } : { t: 'fold' });
  const call = (): HoldemAction => (L.canCheck ? { t: 'check' } : { t: 'call' });
  const raiseTo = (x: number): HoldemAction => {
    if (!L.canRaise) return call();
    let to = Math.round(x / 5) * 5;
    to = Math.max(L.minTo, Math.min(L.maxTo, to));
    // don't leave a silly stub behind: if most of the stack goes in, go all in (or as far as the limit allows)
    if (eff - to < bb * 2 || to > 0.75 * eff) to = L.maxTo;
    return { t: 'raise', to };
  };
  const potOdds = L.toCall / (potNow + L.toCall);

  if (v.street === 0) {
    const sc = cfg.pre(hole);
    const dealt = v.inHand.filter(Boolean).length;
    const tight = dealt >= 7 ? 1.5 : dealt >= 5 ? 0.5 : dealt <= 2 ? -2 : -0.5;
    const late = seat === v.button || (dealt > 3 && seat === (v.button - 1 + v.n) % v.n);
    const M = eff / bb;
    // short stack: push or fold
    if (M <= 12) {
      const pushAt = 8 + tight - (M < 6 ? 2 : 0) - (late ? 1 : 0);
      if (sc >= pushAt) return L.canRaise ? { t: 'raise', to: L.maxTo } : call();
      if (L.canCheck) return { t: 'check' };
      if (L.toCall <= bb / 2 + 1 && sc >= pushAt - 3) return call();
      // facing a shove: call with decent equity
      if (L.toCall > 0) {
        const eq = cfg.equity(hole, [], Math.max(1, opps), cfg.samples(150), rand);
        if (eq - 0.05 >= potOdds) return call();
      }
      return passive();
    }
    const raised = v.curBet > bb;
    if (!raised) {
      const limpers = v.bets.filter((b, i) => i !== seat && b >= bb && i !== v.bbSeat).length;
      if (sc >= 9 + tight) return raiseTo(bb * (3 + limpers));
      if (sc >= 7 + tight) {
        if (late && rand() < 0.5) return raiseTo(bb * (2.5 + limpers));
        return call();
      }
      // steal attempt when folded to us late
      if (late && limpers === 0 && rand() < 0.3 && sc >= 4) return raiseTo(bb * 2.5);
      if (sc >= 6 + tight && L.toCall <= bb / 2) return call();
      if (rand() < 0.03) return call();
      return passive();
    }
    // facing a raise
    const big = L.toCall > 4 * bb || L.toCall > 0.1 * eff;
    if (sc >= 12 + Math.min(0, tight) || (sc >= 11 && dealt <= 3)) {
      if (L.canRaise && rand() < 0.8) return raiseTo(v.curBet * 3);
      return call();
    }
    if (big) {
      const eq = cfg.equity(hole, [], Math.max(1, opps), cfg.samples(300), rand);
      const adj = eq - 0.02 * Math.min(1.5, L.toCall / Math.max(1, potNow - L.toCall));
      if (adj >= potOdds + (dealt <= 2 ? 0 : 0.03) || (sc >= 10 + tight && L.toCall <= 0.2 * eff)) return call();
      return passive();
    }
    if (sc >= 7 + tight) return call();
    if (sc >= 5 && L.toCall <= 2 * bb && rand() < 0.5) return call();
    if (rand() < 0.04) return L.canRaise && rand() < 0.5 ? raiseTo(v.curBet * 3) : call();
    return passive();
  }

  // post-flop
  const samples = cfg.samples(opps <= 2 ? 250 : opps <= 4 ? 200 : 150);
  const eq = cfg.equity(hole, v.board, Math.max(1, opps), samples, rand);
  const river = v.street === 3;
  const betSize = (f: number) => potNow * f;
  if (L.canCheck) {
    if (eq > 0.8 && rand() < 0.85) return raiseTo(v.curBet + betSize(0.6 + rand() * 0.2));
    if (eq > 0.62 && rand() < 0.7) return raiseTo(v.curBet + betSize(0.5 + rand() * 0.2));
    if (eq > 0.5 && opps === 1 && rand() < 0.4) return raiseTo(v.curBet + betSize(0.5));
    const bluffP = river ? 0.07 : 0.12;
    if (opps <= 2 && eq < 0.4 && rand() < bluffP) return raiseTo(v.curBet + betSize(0.5 + rand() * 0.2));
    return { t: 'check' };
  }
  const before = Math.max(bb, potNow - L.toCall);
  const adj = eq - 0.1 * Math.min(1.5, L.toCall / before);
  const allInCall = L.toCall >= stack;
  if (adj > 0.78 && L.canRaise) {
    const target = v.curBet + (potNow + L.toCall) * (0.6 + rand() * 0.2);
    if (target > 0.6 * L.maxTo && adj < 0.85) return call();
    return raiseTo(target);
  }
  if (adj >= potOdds + (allInCall ? 0.06 : 0.02)) return call();
  // occasional float / bluff-raise against small bets
  if (!river && opps === 1 && L.toCall <= potNow * 0.4) {
    const r = rand();
    if (r < 0.05 && L.canRaise) return raiseTo(v.curBet * 2.5);
    if (r < 0.12 && eq > 0.25) return call();
  }
  return { t: 'fold' };
};

/* ------------------------------------------------------------------ Texas Hold'em */

export const HOLDEM: PokerVariant = {
  id: 'holdem',
  holeCards: 2,
  limit: 'nl',
  score: (hole, board) => evalCards([...hole, ...board]),
  best: (hole, board) => bestFive([...hole, ...board]),
  bot: pokerBot({ pre: chen, equity, samples: (n) => n }),
};

export const holdem = makePoker(HOLDEM);
