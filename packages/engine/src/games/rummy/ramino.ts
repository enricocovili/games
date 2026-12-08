import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { frenchDeck, frRank, isJoker } from '../../core/cards';
import { shuffle } from '../../core/rng';
import {
  Meld, MeldRules, MeldShape, RummyAct, attachTo, bestMeld, findAttach, findMelds, findSwap, pickDiscard, points40, swapWild, takeOut,
} from './index';

/*
 * Rummy / Ramino (id 'rummy') — rules chosen (see apps/web/src/games/rummy/rules.ts):
 * - One French deck with 2 jokers (54 cards). Hand size by players still in the match:
 *   2 → 10 cards, 3–4 → 7, 5–6 → 6. One card is turned up to start the discard pile.
 * - Turn: draw from the stock or take the top discard; then meld, lay off on any meld on the
 *   table, swap a joker for the real card it stands for (the joker goes to your hand); then
 *   discard. No opening minimum. The card taken from the discard pile may not be thrown back
 *   the same turn (unless it is the last card in hand).
 * - Melds: sets of 3–4 same rank, different suits; runs of 3+ same suit, ace low (A-2-3) or
 *   high (Q-K-A), never round the corner. Jokers wild, at most one per meld.
 * - Going out: empty your hand, by a final discard or by melding / laying off the last cards.
 *   Rummy ("ramino"): going out in one turn without having laid anything before doubles the
 *   other players' penalties.
 * - Penalties: cards in hand, ace 11, J Q K 10, numbers face value, joker 25.
 *   Reaching 101 eliminates. Last player standing wins (playing solo, the match also ends
 *   when every human is out).
 * - Stock exhausted: the discard pile except its top card is reshuffled. Safety rule: after
 *   8 reshuffles or 400 turns in one hand, the hand ends with no winner and everyone scores
 *   the cards they hold. If a hand would eliminate everyone still in, the lowest total(s) stay in.
 */

export const LIMIT = 101;
const MAX_RESHUFFLES = 8;
const MAX_TURNS = 400;
const HAND_END_DELAY = 5000;

export const raminoRules: MeldRules = {
  wild: isJoker,
  canBeNatural: () => false,
  maxWild: 1,
  fullRun: false,
  swappable: isJoker,
};

export const penalty = (c: string) => (isJoker(c) ? 25 : frRank(c) === 1 ? 11 : frRank(c) >= 11 ? 10 : frRank(c));

/** Cards dealt to each player, by number of players still in the match. */
export const handSize = (active: number) => (active <= 2 ? 10 : active <= 4 ? 7 : 6);

export interface RaminoSummary {
  /** Who went out (null if the hand ended without a winner). */
  winner: Seat | null;
  /** Went out in one go: penalties doubled. */
  rummy: boolean;
  penalties: number[];
  /** Remaining hands, revealed during the end-of-hand pause only. */
  hands: string[][] | null;
  eliminated: Seat[];
}

export interface RaminoState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  stock: string[];
  discard: string[];
  hands: string[][];
  melds: Meld[];
  nextId: number;
  /** Has laid cards (meld, lay-off, swap) in an earlier turn of this hand. */
  laid: boolean[];
  /** Has laid cards during the current turn. */
  laidNow: boolean;
  totals: number[];
  out: boolean[];
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  took: string | null;
  reshuffles: number;
  turns: number;
  phase: 'play' | 'handEnd' | 'over';
  handNo: number;
  last: RaminoSummary | null;
  lastAct: RummyAct | null;
}

export interface RaminoView {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  stockCount: number;
  discardTop: string | null;
  discardCount: number;
  melds: Meld[];
  laid: boolean[];
  laidNow: boolean;
  totals: number[];
  out: boolean[];
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  took: string | null;
  phase: RaminoState['phase'];
  handNo: number;
  last: RaminoSummary | null;
  lastAct: RummyAct | null;
  limit: number;
}

export type RaminoAction =
  | { t: 'draw' }
  | { t: 'take' }
  | { t: 'meld'; cards: string[] }
  | { t: 'attach'; meld: number; cards: string[] }
  | { t: 'swap'; meld: number; card: string }
  | { t: 'discard'; card: string };

const nextActive = (s: RaminoState, from: Seat) => {
  for (let k = 1; k <= s.n; k++) {
    const x = (from + k) % s.n;
    if (!s.out[x]) return x;
  }
  return from;
};

function deal(s: RaminoState): RaminoState {
  const [deck, rng] = shuffle(frenchDeck(1, 2), s.rng);
  s.rng = rng;
  const k = handSize(s.out.filter((o) => !o).length);
  s.hands = s.hands.map(() => []);
  for (let r = 0; r < k; r++) for (let p = 0; p < s.n; p++) if (!s.out[p]) s.hands[p].push(deck.pop()!);
  s.discard = [deck.pop()!];
  s.stock = deck;
  s.melds = [];
  s.laid = s.laid.map(() => false);
  s.laidNow = false;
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

function endHand(t: RaminoState, winner: Seat | null) {
  const rummy = winner !== null && !t.laid[winner];
  const penalties = t.hands.map((h, i) => {
    if (t.out[i] || i === winner) return 0;
    const p = h.reduce((a, c) => a + penalty(c), 0);
    return rummy ? p * 2 : p;
  });
  const alive = t.out.map((o, i) => (o ? -1 : i)).filter((i) => i >= 0);
  alive.forEach((i) => (t.totals[i] += penalties[i]));
  let elim = alive.filter((i) => t.totals[i] >= LIMIT);
  if (elim.length === alive.length) {
    // nobody would be left: the lowest total(s) stay in
    const lo = Math.min(...alive.map((i) => t.totals[i]));
    elim = elim.filter((i) => t.totals[i] > lo);
  }
  elim.forEach((i) => (t.out[i] = true));
  t.last = { winner, rummy, penalties, hands: t.hands.map((h) => h.slice()), eliminated: elim };
  t.phase = 'handEnd';
}

/** Refill the stock from the discard pile (top card stays). Returns false if the hand had to end. */
function refill(t: RaminoState): boolean {
  if (t.stock.length) return true;
  if (t.discard.length <= 1 || t.reshuffles >= MAX_RESHUFFLES) { endHand(t, null); return false; }
  const top = t.discard.pop()!;
  const [st, rng] = shuffle(t.discard, t.rng);
  t.stock = st; t.rng = rng; t.discard = [top];
  t.reshuffles += 1;
  return true;
}

function matchOver(s: RaminoState): boolean {
  const alive = s.out.filter((o) => !o).length;
  if (alive <= 1) return true;
  const humans = s.players.map((p, i) => (!p.bot ? i : -1)).filter((i) => i >= 0);
  return humans.length > 0 && humans.every((h) => s.out[h]);
}

export const ramino: GameEngine<RaminoState, RaminoAction, RaminoView, {}> = {
  id: 'rummy',
  counts: [2, 3, 4, 5, 6],
  coop: false,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const s: RaminoState = {
      n, players, rng: seed >>> 0, stock: [], discard: [], hands: Array.from({ length: n }, () => []),
      melds: [], nextId: 1, laid: Array(n).fill(false), laidNow: false, totals: Array(n).fill(0), out: Array(n).fill(false),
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
    const needPlay = () => { if (t.step !== 'play') throw new IllegalAction('draw first'); };
    /** After a meld or lay-off: an empty hand means going out. */
    const afterLay = (rest: string[], act: RummyAct) => {
      t.hands[seat] = rest;
      t.laidNow = true;
      t.lastAct = act;
      if (rest.length === 0) { t.took = null; endHand(t, seat); }
      return t;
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
        const top = t.discard.pop();
        if (!top) throw new IllegalAction('empty discard pile');
        hand.push(top);
        t.took = top;
        t.step = 'play';
        t.lastAct = { seat, t: 'take', cards: [top] };
        return t;
      }
      case 'meld': {
        needPlay();
        const rest = takeOut(hand, a.cards);
        const m = bestMeld(a.cards, raminoRules);
        if (!m) throw new IllegalAction('invalid meld');
        t.melds.push({ ...m, id: t.nextId++, owner: seat });
        return afterLay(rest, { seat, t: 'meld', cards: a.cards.slice() });
      }
      case 'attach': {
        needPlay();
        const mi = t.melds.findIndex((m) => m.id === a.meld);
        if (mi < 0) throw new IllegalAction('no such meld');
        const rest = takeOut(hand, a.cards);
        const nm = attachTo(t.melds[mi], a.cards, raminoRules);
        if (!nm) throw new IllegalAction('cards do not fit');
        t.melds[mi] = { ...t.melds[mi], ...nm };
        return afterLay(rest, { seat, t: 'attach', cards: a.cards.slice() });
      }
      case 'swap': {
        needPlay();
        const mi = t.melds.findIndex((m) => m.id === a.meld);
        if (mi < 0) throw new IllegalAction('no such meld');
        const rest = takeOut(hand, [a.card]);
        const r = swapWild(t.melds[mi], a.card, raminoRules);
        if (!r) throw new IllegalAction('no joker to swap');
        t.melds[mi] = { ...t.melds[mi], ...r.meld };
        t.hands[seat] = [...rest, r.freed];
        t.laidNow = true;
        t.lastAct = { seat, t: 'swap', cards: [a.card] };
        return t;
      }
      case 'discard': {
        needPlay();
        const rest = takeOut(hand, [a.card]);
        if (a.card === t.took && rest.length > 0) throw new IllegalAction('cannot discard the card you took');
        t.hands[seat] = rest;
        t.discard.push(a.card);
        t.lastAct = { seat, t: 'discard', cards: [a.card] };
        t.took = null;
        if (rest.length === 0) { endHand(t, seat); return t; }
        if (t.laidNow) t.laid[seat] = true;
        t.laidNow = false;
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
      laid: s.laid.slice(),
      laidNow: s.laidNow,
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
    return raminoBot(v, seat);
  },
};

/* ------------------------------------------------------------------ bot */

/** Meld value for the bot: shed as many penalty points as possible. */
const shedValue = (m: MeldShape) => points40(m) + m.cards.length * 3 - m.wilds.length * 2;

export function raminoBot(v: RaminoView, seat: Seat): RaminoAction {
  const R = raminoRules;
  const hand = v.hand;
  const top = v.discardTop;

  if (v.step === 'draw') {
    if (top) {
      const withTop = findMelds([...hand, top], { R, must: top, value: shedValue, budget: 1500 });
      const fits = v.melds.some((m) => attachTo(m, [top], R));
      if ((withTop.melds.length && withTop.value > 0) || fits) return { t: 'take' };
    }
    return { t: 'draw' };
  }

  // play step: lay everything that helps, one action at a time
  const res = findMelds(hand, { R, value: shedValue, budget: 2500 });
  if (res.melds.length) return { t: 'meld', cards: res.melds[0].cards };
  // lay off a joker only when close to going out (keep it for own melds otherwise)
  const at = findAttach(hand, v.melds, R, hand.length <= 2);
  if (at) return { t: 'attach', meld: at.meld, cards: at.cards };
  const sw = findSwap(hand, v.melds, R);
  if (sw) return { t: 'swap', meld: sw.meld, card: sw.card };

  const card = pickDiscard(hand, {
    R, cardValue: penalty, avoid: v.took,
    tableFits: (c) => v.melds.some((m) => !!attachTo(m, [c], R)),
  });
  return { t: 'discard', card };
}
