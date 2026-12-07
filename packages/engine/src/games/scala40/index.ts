import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { frenchDeck, frRank, isJoker } from '../../core/cards';
import { shuffle } from '../../core/rng';
import {
  Meld, MeldRules, MeldShape, RummyAct, attachTo, bestMeld, findAttach, findMelds, findSwap, pickDiscard,
  points40, swapWild, takeOut, trimToLeave,
} from '../rummy';

/*
 * Scala 40 — rules chosen (see apps/web/src/games/scala40/rules.ts):
 * - 108 cards, 13 each, one card turned up to start the discard pile.
 * - Draw from the stock, or take the top discard: only if already opened, or by opening
 *   with it in the same action (takeOpen).
 * - Opening: one or more melds worth >= 40 in a single action. Afterwards: new melds,
 *   attach to any meld on the table, swap a joker for the card it stands for.
 * - Jokers wild, max one per meld; 2s are natural. Ace low (A-2-3) or high (Q-K-A), no wrap.
 * - Closing requires a final discard: melds/attachments must always leave at least one card.
 *   You may not discard the card you took from the pile this turn (unless it is your last card).
 * - Stock exhausted: the discard pile except its top card is reshuffled. House safety rule:
 *   after 5 reshuffles or 400 turns in one hand (or if nothing can be reshuffled) the hand ends
 *   with no winner and everyone scores the cards they hold.
 * - Penalties: cards in hand (A 11, figures 10, numbers face value, joker 25); never opened = 100.
 *   Reaching 101 eliminates. Last player standing wins.
 */

export const OPEN_MIN = 40;
export const LIMIT = 101;
export const NOT_OPENED = 100;
const MAX_RESHUFFLES = 5;
const MAX_TURNS = 400;
const HAND_END_DELAY = 5000;

export const rules40: MeldRules = {
  wild: isJoker,
  canBeNatural: () => false,
  maxWild: 1,
  fullRun: false,
  swappable: isJoker,
};

export const penalty = (c: string) => (isJoker(c) ? 25 : frRank(c) === 1 ? 11 : frRank(c) >= 11 ? 10 : frRank(c));

export interface Scala40Summary {
  /** Who went out (null if the hand ended without a winner). */
  winner: Seat | null;
  penalties: number[];
  /** Remaining hands, revealed during the end-of-hand pause only. */
  hands: string[][] | null;
  eliminated: Seat[];
}

export interface Scala40State {
  n: number;
  players: PlayerInfo[];
  rng: number;
  stock: string[];
  discard: string[];
  hands: string[][];
  melds: Meld[];
  nextId: number;
  opened: boolean[];
  totals: number[];
  out: boolean[];
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  took: string | null;
  reshuffles: number;
  /** Turns played in this hand (safety cap). */
  turns: number;
  phase: 'play' | 'handEnd' | 'over';
  handNo: number;
  last: Scala40Summary | null;
  lastAct: RummyAct | null;
}

export interface Scala40View {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  stockCount: number;
  discardTop: string | null;
  discardCount: number;
  melds: Meld[];
  opened: boolean[];
  totals: number[];
  out: boolean[];
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  took: string | null;
  phase: Scala40State['phase'];
  handNo: number;
  last: Scala40Summary | null;
  lastAct: RummyAct | null;
  openMin: number;
  limit: number;
}

export type Scala40Action =
  | { t: 'draw' }
  | { t: 'take' }
  | { t: 'takeOpen'; melds: string[][] }
  | { t: 'open'; melds: string[][] }
  | { t: 'meld'; cards: string[] }
  | { t: 'attach'; meld: number; cards: string[] }
  | { t: 'swap'; meld: number; card: string }
  | { t: 'discard'; card: string };

const nextActive = (s: Scala40State, from: Seat) => {
  for (let k = 1; k <= s.n; k++) {
    const x = (from + k) % s.n;
    if (!s.out[x]) return x;
  }
  return from;
};

function deal(s: Scala40State): Scala40State {
  const [deck, rng] = shuffle(frenchDeck(2, 2), s.rng);
  s.rng = rng;
  s.hands = s.hands.map(() => []);
  for (let r = 0; r < 13; r++) for (let p = 0; p < s.n; p++) if (!s.out[p]) s.hands[p].push(deck.pop()!);
  s.discard = [deck.pop()!];
  s.stock = deck;
  s.melds = [];
  s.opened = s.opened.map(() => false);
  s.turn = nextActive(s, s.dealer);
  s.step = 'draw';
  s.took = null;
  s.reshuffles = 0;
  s.turns = 0;
  s.phase = 'play';
  s.handNo += 1;
  s.lastAct = null;
  return s;
}

/** Validate a list of new melds made from `pool`; returns shapes + remaining pool. */
function parseMelds(pool: string[], melds: string[][]): { shapes: MeldShape[]; rest: string[]; total: number } {
  if (!Array.isArray(melds) || !melds.length) throw new IllegalAction('no melds');
  let rest = pool;
  const shapes: MeldShape[] = [];
  for (const cs of melds) {
    rest = takeOut(rest, cs);
    const m = bestMeld(cs, rules40);
    if (!m) throw new IllegalAction('invalid meld');
    shapes.push(m);
  }
  return { shapes, rest, total: shapes.reduce((a, m) => a + points40(m), 0) };
}

function endHand(t: Scala40State, winner: Seat | null) {
  const penalties = t.hands.map((h, i) => {
    if (t.out[i] || i === winner) return 0;
    if (!t.opened[i]) return NOT_OPENED;
    return h.reduce((a, c) => a + penalty(c), 0);
  });
  const eliminated: Seat[] = [];
  penalties.forEach((p, i) => {
    if (t.out[i]) return;
    t.totals[i] += p;
    if (t.totals[i] >= LIMIT) { t.out[i] = true; eliminated.push(i); }
  });
  t.last = { winner, penalties, hands: t.hands.map((h) => h.slice()), eliminated };
  t.phase = 'handEnd';
}

/** Refill the stock from the discard pile (top card stays). Returns false if the hand had to end. */
function refill(t: Scala40State): boolean {
  if (t.stock.length) return true;
  if (t.discard.length <= 1 || t.reshuffles >= MAX_RESHUFFLES) { endHand(t, null); return false; }
  const top = t.discard.pop()!;
  const [st, rng] = shuffle(t.discard, t.rng);
  t.stock = st; t.rng = rng; t.discard = [top];
  t.reshuffles += 1;
  return true;
}

function matchOver(s: Scala40State): boolean {
  const alive = s.out.filter((o) => !o).length;
  if (alive <= 1) return true;
  const humans = s.players.map((p, i) => (!p.bot ? i : -1)).filter((i) => i >= 0);
  return humans.length > 0 && humans.every((h) => s.out[h]);
}

export const scala40: GameEngine<Scala40State, Scala40Action, Scala40View, {}> = {
  id: 'scala40',
  counts: [2, 3, 4, 5, 6],
  coop: false,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const s: Scala40State = {
      n, players, rng: seed >>> 0, stock: [], discard: [], hands: Array.from({ length: n }, () => []),
      melds: [], nextId: 1, opened: Array(n).fill(false), totals: Array(n).fill(0), out: Array(n).fill(false),
      dealer: n - 1, turn: 0, step: 'draw', took: null, reshuffles: 0, turns: 0, phase: 'play', handNo: 0, last: null, lastAct: null,
    };
    return deal(s);
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const t = structuredClone(s);
    const hand = t.hands[seat];
    const addMelds = (shapes: MeldShape[]) => {
      for (const m of shapes) t.melds.push({ ...m, id: t.nextId++, owner: seat });
    };

    switch (a.t) {
      case 'draw': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        if (!refill(t)) return t;
        hand.push(t.stock.pop()!);
        t.step = 'play';
        t.lastAct = { seat, t: 'draw' };
        return t;
      }
      case 'take': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        if (!t.opened[seat]) throw new IllegalAction('open first');
        const top = t.discard.pop();
        if (!top) throw new IllegalAction('empty discard pile');
        hand.push(top);
        t.took = top;
        t.step = 'play';
        t.lastAct = { seat, t: 'take', cards: [top] };
        return t;
      }
      case 'takeOpen': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        if (t.opened[seat]) throw new IllegalAction('already opened');
        const top = t.discard[t.discard.length - 1];
        if (!top) throw new IllegalAction('empty discard pile');
        const { shapes, rest, total } = parseMelds([...hand, top], a.melds);
        if (!shapes.some((m) => m.cards.includes(top))) throw new IllegalAction('must use the discard');
        if (total < OPEN_MIN) throw new IllegalAction('need 40 points to open');
        if (rest.length < 1) throw new IllegalAction('keep a card to discard');
        t.discard.pop();
        t.hands[seat] = rest;
        addMelds(shapes);
        t.opened[seat] = true;
        t.took = top;
        t.step = 'play';
        t.lastAct = { seat, t: 'takeOpen', cards: [top] };
        return t;
      }
      case 'open': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        if (t.opened[seat]) throw new IllegalAction('already opened');
        const { shapes, rest, total } = parseMelds(hand, a.melds);
        if (total < OPEN_MIN) throw new IllegalAction('need 40 points to open');
        if (rest.length < 1) throw new IllegalAction('keep a card to discard');
        t.hands[seat] = rest;
        addMelds(shapes);
        t.opened[seat] = true;
        t.lastAct = { seat, t: 'open' };
        return t;
      }
      case 'meld': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        if (!t.opened[seat]) throw new IllegalAction('open first');
        const { shapes, rest } = parseMelds(hand, [a.cards]);
        if (rest.length < 1) throw new IllegalAction('keep a card to discard');
        t.hands[seat] = rest;
        addMelds(shapes);
        t.lastAct = { seat, t: 'meld', cards: a.cards.slice() };
        return t;
      }
      case 'attach': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        if (!t.opened[seat]) throw new IllegalAction('open first');
        const mi = t.melds.findIndex((m) => m.id === a.meld);
        if (mi < 0) throw new IllegalAction('no such meld');
        const rest = takeOut(hand, a.cards);
        if (rest.length < 1) throw new IllegalAction('keep a card to discard');
        const nm = attachTo(t.melds[mi], a.cards, rules40);
        if (!nm) throw new IllegalAction('cards do not fit');
        t.melds[mi] = { ...t.melds[mi], ...nm };
        t.hands[seat] = rest;
        t.lastAct = { seat, t: 'attach', cards: a.cards.slice() };
        return t;
      }
      case 'swap': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        if (!t.opened[seat]) throw new IllegalAction('open first');
        const mi = t.melds.findIndex((m) => m.id === a.meld);
        if (mi < 0) throw new IllegalAction('no such meld');
        const rest = takeOut(hand, [a.card]);
        const r = swapWild(t.melds[mi], a.card, rules40);
        if (!r) throw new IllegalAction('no joker to swap');
        t.melds[mi] = { ...t.melds[mi], ...r.meld };
        t.hands[seat] = [...rest, r.freed];
        t.lastAct = { seat, t: 'swap', cards: [a.card] };
        return t;
      }
      case 'discard': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        const rest = takeOut(hand, [a.card]);
        if (a.card === t.took && rest.length > 0) throw new IllegalAction('cannot discard the card you took');
        t.hands[seat] = rest;
        t.discard.push(a.card);
        t.lastAct = { seat, t: 'discard', cards: [a.card] };
        t.took = null;
        if (rest.length === 0) { endHand(t, seat); return t; }
        if (++t.turns >= MAX_TURNS) { endHand(t, null); return t; }
        t.turn = nextActive(t, seat);
        t.step = 'draw';
        refill(t);
        return t;
      }
      default:
        throw new IllegalAction('unknown action');
    }
  },

  pending: (s) => (s.phase === 'handEnd' ? { delay: HAND_END_DELAY } : null),

  step(s) {
    if (s.phase !== 'handEnd') return s;
    const t = structuredClone(s);
    if (t.last) t.last.hands = null;
    if (matchOver(t)) { t.phase = 'over'; return t; }
    t.dealer = nextActive(t, t.dealer);
    return deal(t);
  },

  view(s, seat) {
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: seat >= 0 ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      stockCount: s.stock.length,
      discardTop: s.discard[s.discard.length - 1] ?? null,
      discardCount: s.discard.length,
      melds: structuredClone(s.melds),
      opened: s.opened.slice(),
      totals: s.totals.slice(),
      out: s.out.slice(),
      dealer: s.dealer,
      turn: s.turn,
      step: s.step,
      took: s.took,
      phase: s.phase,
      handNo: s.handNo,
      last: s.last ? structuredClone(s.last) : null,
      lastAct: s.lastAct ? structuredClone(s.lastAct) : null,
      openMin: OPEN_MIN,
      limit: LIMIT,
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const alive = s.totals.map((_, i) => i).filter((i) => !s.out[i]);
    let winners: Seat[] = alive;
    if (alive.length > 1) {
      const lo = Math.min(...alive.map((i) => s.totals[i]));
      winners = alive.filter((i) => s.totals[i] === lo);
    }
    return { winners, scores: s.totals.slice() };
  },

  bot(v, seat) {
    return botMove(v, seat);
  },
};

/* ------------------------------------------------------------------ bot */

const keepFor = (hand: string[], melds: MeldShape[]) => hand.filter((c) => !melds.some((m) => m.cards.includes(c)));

export function botMove(v: Scala40View, seat: Seat): Scala40Action {
  const hand = v.hand;
  const opened = v.opened[seat];
  const R = rules40;
  const top = v.discardTop;

  if (v.step === 'draw') {
    if (top) {
      if (opened) {
        const withTop = findMelds([...hand, top], { R, must: top, budget: 1500 });
        const fits = hand.length >= 2 && v.melds.some((m) => attachTo(m, [top], R));
        if ((withTop.melds.length && withTop.value > 0) || fits) return { t: 'take' };
      } else {
        const res = findMelds([...hand, top], { R, must: top, budget: 2500 });
        if (res.melds.length && res.value >= OPEN_MIN) {
          // keep the discard inside the first meld; the rest may be trimmed
          const [first, ...others] = res.melds;
          const trimmed = trimToLeave(others, hand.length + 1 - first.cards.length, 1, R, points40, OPEN_MIN - points40(first));
          if (trimmed) return { t: 'takeOpen', melds: [first, ...trimmed].map((m) => m.cards) };
        }
      }
    }
    return { t: 'draw' };
  }

  // play step
  if (!opened) {
    const res = findMelds(hand, { R, budget: 2500 });
    if (res.value >= OPEN_MIN) {
      const trimmed = trimToLeave(res.melds, hand.length, 1, R, points40, OPEN_MIN);
      if (trimmed && trimmed.length) return { t: 'open', melds: trimmed.map((m) => m.cards) };
    }
  } else {
    const res = findMelds(hand, { R, budget: 2500 });
    if (res.melds.length) {
      const trimmed = trimToLeave(res.melds, hand.length, 1, R, points40);
      if (trimmed && trimmed.length) return { t: 'meld', cards: trimmed[0].cards };
    }
    if (hand.length >= 2) {
      const at = findAttach(hand, v.melds, R, hand.length <= 3);
      if (at) return { t: 'attach', meld: at.meld, cards: at.cards };
    }
    const sw = findSwap(hand, v.melds, R);
    if (sw) return { t: 'swap', meld: sw.meld, card: sw.card };
  }

  const keep = opened ? [] : findMelds(hand, { R, budget: 800 }).melds;
  const spare = keepFor(hand, keep);
  const pool = spare.filter((c) => c !== v.took).length ? spare : hand;
  const card = pickDiscard(pool, {
    R, cardValue: penalty, avoid: v.took,
    tableFits: (c) => v.melds.some((m) => !!attachTo(m, [c], R)),
  });
  return { t: 'discard', card };
}
