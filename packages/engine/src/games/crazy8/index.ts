import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { nextRand, shuffle } from '../../core/rng';
import { frenchDeck, frRank, frSuit, FR_SUITS, FrSuit } from '../../core/cards';

/**
 * Crazy Eights (Otto matto): a shedding game for 2–7 players with one 52-card French deck.
 * Match the top of the discard pile by suit or by rank; eights are wild and name the next suit.
 * Can't (or won't) play: draw. First to empty their hand wins the hand and scores the penalty points left in
 * the other hands (8 = 50, K Q J = 10, ace = 1, others face value). Hands are played until someone reaches
 * the target score.
 *
 * Hand size: 5 cards with 2 players, 7 with 3–4, 5 again with 5–7 (so the stock never starts too thin).
 */

export type DrawMode = 'one' | 'until';
export interface C8Options {
  /** Match score: the first player to reach it wins. */
  target: number;
  /** 'one': draw a single card, play it if it fits or keep it. 'until': keep drawing until a card fits. */
  draw: DrawMode;
}

export const handSize = (n: number) => (n === 3 || n === 4 ? 7 : 5);
/** Default match target: 100 with two players, 25 more per extra player (more opponents, bigger hauls per hand). */
export const defaultTarget = (n: number) => 100 + 25 * (n - 2);
const HAND_END_DELAY = 4500;
/** Safety cap on actions in one hand (a hand that drags on this long is scored as blocked). */
export const MAX_PLAYS = 1500;

export const isEight = (c: string) => c[0] === '8';
/** Penalty points of a card left in hand. */
export function points(c: string): number {
  if (isEight(c)) return 50;
  const r = frRank(c);
  return r >= 11 ? 10 : r;
}
export const handPoints = (h: readonly string[]) => h.reduce((a, c) => a + points(c), 0);

/** Does `card` fit on `top` with `suit` in force? Eights always do. */
export function matches(card: string, top: string, suit: FrSuit): boolean {
  if (isEight(card)) return true;
  if (frSuit(card) === suit) return true;
  // after an eight only the named suit (or another eight) fits
  return !isEight(top) && card[0] === top[0];
}

export const legalPlays = (hand: readonly string[], top: string, suit: FrSuit) => hand.filter((c) => matches(c, top, suit));

export type C8Event =
  | { type: 'play'; seat: Seat; card: string; suit: FrSuit }
  /** n cards drawn; kept: the last one fits and may be played now. */
  | { type: 'draw'; seat: Seat; n: number; kept: boolean; reshuffled?: boolean }
  /** kept: passed on a playable drawn card; otherwise passed with nothing to draw or play. */
  | { type: 'pass'; seat: Seat; kept: boolean };

export interface C8Summary {
  /** Who won the hand: went out, or lowest count in a blocked hand. -1: blocked with a tie, nobody scores. */
  winner: Seat;
  blocked: boolean;
  /** Penalty points left in each hand. */
  points: number[];
  /** Points scored by the winner. */
  gained: number;
  /** Everyone's cards, shown during the end-of-hand pause and at the end of the match. */
  hands: string[][] | null;
}

export interface C8State {
  n: number;
  players: PlayerInfo[];
  rng: number;
  opts: C8Options;
  hands: string[][];
  stock: string[];
  /** Top card last. */
  discard: string[];
  /** Suit in force (the one named with an eight). */
  suit: FrSuit;
  turn: Seat;
  dealer: Seat;
  /** 'drawn': the player drew a playable card and may play it or keep it. */
  phase: 'play' | 'drawn' | 'handEnd' | 'over';
  drawn: string | null;
  totals: number[];
  handNo: number;
  last: C8Event | null;
  summary: C8Summary | null;
  /** Public memory: the suit in force when each seat last drew instead of playing (null once they play). */
  drewOn: (FrSuit | null)[];
  plays: number;
  /** Actions in the current hand (safety cap). */
  handPlays: number;
  reshuffles: number;
  /** Consecutive turns with nothing to play and nothing to draw (ends a blocked hand). */
  stuck: number;
}

export interface C8View {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  stockCount: number;
  discardCount: number;
  top: string;
  suit: FrSuit;
  turn: Seat;
  dealer: Seat;
  phase: C8State['phase'];
  /** The card I just drew and may play (null for everybody else). */
  drawn: string | null;
  totals: number[];
  target: number;
  drawMode: DrawMode;
  handNo: number;
  last: C8Event | null;
  summary: C8Summary | null;
  drewOn: (FrSuit | null)[];
  plays: number;
  reshuffles: number;
  /** Can the stock (or a reshuffle of the discards) give a card right now? */
  canDraw: boolean;
  /** Ids of my cards I may play right now. */
  playable: string[];
}

export type C8Action =
  | { type: 'play'; card: string; suit?: FrSuit }
  | { type: 'draw' }
  | { type: 'pass' };

/* ------------------------------------------------------------------ helpers */

const next = (s: { n: number }, from: Seat) => (from + 1) % s.n;
const topOf = (s: { discard: string[] }) => s.discard[s.discard.length - 1];
const drawable = (s: C8State) => s.stock.length > 0 || s.discard.length > 1;

/** Deal a fresh hand (mutates t): shuffle, deal, turn up a starter that is not an eight. */
function deal(t: C8State) {
  let deck: string[];
  [deck, t.rng] = shuffle(frenchDeck(), t.rng);
  const k = handSize(t.n);
  t.hands = Array.from({ length: t.n }, () => deck.splice(0, k));
  let first = deck.shift()!;
  // an eight is buried in the stock at a random depth and the next card is turned
  while (isEight(first)) {
    let r: number;
    [r, t.rng] = nextRand(t.rng);
    deck.splice(1 + Math.floor(r * (deck.length - 1)), 0, first);
    first = deck.shift()!;
  }
  t.stock = deck;
  t.discard = [first];
  t.suit = frSuit(first);
  t.turn = next(t, t.dealer);
  t.phase = 'play';
  t.drawn = null;
  t.handNo++;
  t.last = null;
  t.drewOn = Array(t.n).fill(null);
  t.handPlays = 0;
  t.stuck = 0;
}

/** Draw one card for `seat` (mutates t). An empty stock takes the discards except the top. */
function drawOne(t: C8State, seat: Seat): { card: string | null; reshuffled: boolean } {
  let reshuffled = false;
  if (!t.stock.length && t.discard.length > 1) {
    const top = t.discard.pop()!;
    [t.stock, t.rng] = shuffle(t.discard, t.rng);
    t.discard = [top];
    t.reshuffles++;
    reshuffled = true;
  }
  const c = t.stock.shift() ?? null;
  if (c) t.hands[seat].push(c);
  return { card: c, reshuffled };
}

/** End the hand (mutates t): `winner` went out, or null for a blocked hand (lowest count wins). */
function endHand(t: C8State, winner: Seat | null) {
  const pts = t.hands.map(handPoints);
  let w: Seat, gained: number;
  if (winner !== null) {
    w = winner;
    gained = pts.reduce((a, p) => a + p, 0);
  } else {
    // blocked: the lowest count wins the difference with each other hand; a tie for lowest scores nothing
    const lo = Math.min(...pts);
    const low = pts.map((p, i) => (p === lo ? i : -1)).filter((i) => i >= 0);
    w = low.length === 1 ? low[0] : -1;
    gained = w >= 0 ? pts.reduce((a, p, i) => (i === w ? a : a + p - lo), 0) : 0;
  }
  if (w >= 0) t.totals[w] += gained;
  t.summary = { winner: w, blocked: winner === null, points: pts, gained, hands: structuredClone(t.hands) };
  t.phase = 'handEnd';
  t.drawn = null;
}

const SUIT_SET = new Set<string>(FR_SUITS);

/* ------------------------------------------------------------------ engine */

export const crazy8: GameEngine<C8State, C8Action, C8View, C8Options> = {
  id: 'crazy8',
  counts: [2, 3, 4, 5, 6, 7],
  coop: false,
  defaultOptions: (n) => ({ target: defaultTarget(n), draw: 'one' }),

  setup({ players, seed, options }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const def = this.defaultOptions(n);
    const opts: C8Options = {
      target: Number.isInteger(options?.target) && options.target > 0 ? options.target : def.target,
      draw: options?.draw === 'until' ? 'until' : 'one',
    };
    let rng = seed >>> 0;
    let r: number;
    [r, rng] = nextRand(rng);
    const t: C8State = {
      n, players, rng, opts, hands: [], stock: [], discard: [], suit: 'h', turn: 0, dealer: Math.floor(r * n),
      phase: 'play', drawn: null, totals: Array(n).fill(0), handNo: 0, last: null, summary: null,
      drewOn: Array(n).fill(null), plays: 0, handPlays: 0, reshuffles: 0, stuck: 0,
    };
    deal(t);
    return t;
  },

  toAct: (s) => (s.phase === 'play' || s.phase === 'drawn' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play' && s.phase !== 'drawn') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const top = topOf(s);

    if (a.type === 'draw') {
      if (s.phase !== 'play') throw new IllegalAction('already drew');
      if (!drawable(s)) throw new IllegalAction('nothing to draw');
      const t = structuredClone(s);
      let n = 0, kept = false, reshuffled = false;
      for (;;) {
        const d = drawOne(t, seat);
        reshuffled ||= d.reshuffled;
        if (!d.card) break;
        n++;
        if (matches(d.card, top, t.suit)) { kept = true; t.drawn = d.card; break; }
        if (t.opts.draw === 'one') break;
      }
      t.plays++;
      t.handPlays++;
      t.stuck = 0;
      t.drewOn[seat] = t.suit;
      t.last = { type: 'draw', seat, n, kept, ...(reshuffled ? { reshuffled } : {}) };
      if (kept) t.phase = 'drawn';
      else t.turn = next(t, seat);
      if (t.handPlays >= MAX_PLAYS) endHand(t, null);
      return t;
    }

    if (a.type === 'pass') {
      const t = structuredClone(s);
      if (s.phase === 'drawn') {
        t.phase = 'play';
        t.drawn = null;
        t.drewOn[seat] = null; // they now hold a card that fits
        t.last = { type: 'pass', seat, kept: true };
      } else {
        if (drawable(s)) throw new IllegalAction('draw first');
        if (legalPlays(s.hands[seat], top, s.suit).length) throw new IllegalAction('you can play');
        t.stuck++;
        t.last = { type: 'pass', seat, kept: false };
      }
      t.plays++;
      t.handPlays++;
      t.turn = next(t, seat);
      if (t.stuck >= t.n || t.handPlays >= MAX_PLAYS) endHand(t, null);
      return t;
    }

    if (a.type !== 'play') throw new IllegalAction('bad action');
    const card = s.hands[seat].find((c) => c === a.card);
    if (!card) throw new IllegalAction('card not in hand');
    if (s.phase === 'drawn' && card !== s.drawn) throw new IllegalAction('only the drawn card can be played');
    if (!matches(card, top, s.suit)) throw new IllegalAction('card does not match');
    let suit = frSuit(card);
    if (isEight(card)) {
      if (typeof a.suit !== 'string' || !SUIT_SET.has(a.suit)) throw new IllegalAction('name a suit');
      suit = a.suit;
    }

    const t = structuredClone(s);
    t.hands[seat] = t.hands[seat].filter((c) => c !== card);
    t.discard.push(card);
    t.suit = suit;
    t.phase = 'play';
    t.drawn = null;
    t.plays++;
    t.handPlays++;
    t.stuck = 0;
    t.drewOn[seat] = null;
    t.last = { type: 'play', seat, card, suit };
    if (!t.hands[seat].length) { endHand(t, seat); return t; }
    t.turn = next(t, seat);
    if (t.handPlays >= MAX_PLAYS) endHand(t, null);
    return t;
  },

  pending: (s) => (s.phase === 'handEnd' ? { delay: HAND_END_DELAY } : null),

  step(s) {
    if (s.phase !== 'handEnd') return s;
    const t = structuredClone(s);
    if (t.totals.some((p) => p >= t.opts.target)) { t.phase = 'over'; return t; }
    t.summary!.hands = null;
    t.dealer = next(t, t.dealer);
    deal(t);
    return t;
  },

  view(s, seat) {
    const player = seat >= 0 && seat < s.n;
    const top = topOf(s);
    const myTurn = player && seat === s.turn;
    let playable: string[] = [];
    if (myTurn && s.phase === 'play') playable = legalPlays(s.hands[seat], top, s.suit);
    else if (myTurn && s.phase === 'drawn' && s.drawn) playable = [s.drawn];
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: player ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      stockCount: s.stock.length,
      discardCount: s.discard.length,
      top,
      suit: s.suit,
      turn: s.turn,
      dealer: s.dealer,
      phase: s.phase,
      drawn: myTurn ? s.drawn : null,
      totals: s.totals.slice(),
      target: s.opts.target,
      drawMode: s.opts.draw,
      handNo: s.handNo,
      last: s.last ? structuredClone(s.last) : null,
      summary: s.summary ? structuredClone(s.summary) : null,
      drewOn: s.drewOn.slice(),
      plays: s.plays,
      reshuffles: s.reshuffles,
      canDraw: drawable(s),
      playable,
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const hi = Math.max(...s.totals);
    return {
      winners: s.totals.map((p, i) => (p === hi ? i : -1)).filter((i) => i >= 0),
      scores: s.totals.slice(),
      detail: { target: s.opts.target, hands: s.handNo },
    };
  },

  bot(v, _seat, rand) {
    return botMove(v, rand);
  },
};

/* ------------------------------------------------------------------ bot
 * Greedy, from the bot's own view only. Keeps eights for when nothing else fits (or to stop an opponent about
 * to go out), stays in or switches to the suit it holds most of, dumps high cards when someone is close to
 * going out, and moves the suit away from a player down to one or two cards — towards a suit that player was
 * seen drawing on, when it knows one.
 */

/** The suit to name with an eight: the one I hold most of (count, then points), nudged towards a suit the next player lacks (`weak`) and away from `notSuit`. */
export function bestSuit(hand: readonly string[], rand: () => number, weak: FrSuit | null = null, notSuit: FrSuit | null = null): FrSuit {
  let best: FrSuit = FR_SUITS[Math.floor(rand() * 4)], bestScore = -Infinity;
  for (const s of FR_SUITS) {
    const mine = hand.filter((c) => !isEight(c) && frSuit(c) === s);
    let score = mine.length * 10 + handPoints(mine) * 0.1;
    if (weak === s) score += 12;
    if (notSuit === s) score -= 6;
    score += rand() * 0.5;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}

export function botMove(v: C8View, rand: () => number): C8Action {
  const legal = v.hand.filter((c) => v.playable.includes(c));
  const nxt = (v.me + 1) % v.n;
  const nextCount = v.handCounts[nxt];
  const minOpp = Math.min(...v.handCounts.filter((_, i) => i !== v.me));
  // how urgent it is to stop the next player (and anyone else) from going out
  const threat = Math.max(nextCount <= 1 ? 1.6 : nextCount <= 2 ? 1 : nextCount <= 3 ? 0.35 : 0, minOpp <= 1 ? 0.7 : minOpp <= 2 ? 0.35 : 0);
  const weak = nextCount <= 3 ? v.drewOn[nxt] : null;

  const play = (c: string): C8Action => {
    if (!isEight(c)) return { type: 'play', card: c };
    const rest = v.hand.filter((x) => x !== c);
    return { type: 'play', card: c, suit: bestSuit(rest, rand, weak, threat >= 1 ? v.suit : null) };
  };

  if (v.phase === 'drawn') {
    const c = legal[0];
    if (!c) return { type: 'pass' };
    // a drawn eight is worth keeping for later, unless it is needed now
    if (isEight(c) && threat < 1 && v.hand.length > 3) return { type: 'pass' };
    return play(c);
  }
  if (!legal.length) return v.canDraw ? { type: 'draw' } : { type: 'pass' };

  const plain = legal.filter((c) => !isEight(c));
  const eights = legal.filter(isEight);
  if (!plain.length) {
    // only eights fit: play one (keeping it costs a draw and 50 points if someone goes out)
    return play(eights[0]);
  }

  const inSuit = (s: FrSuit, except: string) => v.hand.filter((x) => x !== except && !isEight(x) && frSuit(x) === s).length;
  let best = plain[0], bestScore = -Infinity;
  for (const c of plain) {
    const s = frSuit(c);
    let score = points(c) * 0.08 * (1 + 2 * threat);
    // stay in (or switch to) the suit I'm strong in
    score += 0.9 * inSuit(s, c);
    if (s !== v.suit) score += threat * 1.5;
    if (weak && s === weak) score += threat * 3;
    score += rand() * 0.6;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  // an eight beats a plain card only to move the suit away from a player down to their last card
  if (eights.length && threat >= 1.6 && frSuit(best) === v.suit) return play(eights[0]);
  return play(best);
}
