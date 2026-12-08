import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { nextRand, shuffle } from '../../core/rng';

/**
 * Color match: a shedding game for 2–8 players with a 108-card colour deck.
 * Match the top of the discard pile by colour or by symbol, or play a wild; action cards skip, reverse
 * and make the next player draw. Down to one card you must call "last card!" or draw two. First to empty
 * their hand wins.
 */

export const COLORS = ['coral', 'teal', 'violet', 'ochre'] as const;
export const HAND = 7;

export type Kind = 'num' | 'skip' | 'rev' | 'd2' | 'wild' | 'w4';
/** c: colour 0–3, or -1 for wilds. n: the number on number cards. */
export interface Card { id: string; c: number; k: Kind; n?: number }

export const isWild = (c: Card) => c.k === 'wild' || c.k === 'w4';

/** Per colour one 0, two each of 1–9, skip, reverse and +2 (25 × 4); plus four wild and four wild +4. */
export function makeDeck(): Card[] {
  const out: Card[] = [];
  let i = 0;
  const id = () => `m${String(i++).padStart(3, '0')}`;
  COLORS.forEach((_, c) => {
    out.push({ id: id(), c, k: 'num', n: 0 });
    for (let n = 1; n <= 9; n++) for (let j = 0; j < 2; j++) out.push({ id: id(), c, k: 'num', n });
    for (const k of ['skip', 'rev', 'd2'] as const) for (let j = 0; j < 2; j++) out.push({ id: id(), c, k });
  });
  for (let j = 0; j < 4; j++) out.push({ id: id(), c: -1, k: 'wild' });
  for (let j = 0; j < 4; j++) out.push({ id: id(), c: -1, k: 'w4' });
  return out;
}

/** Penalty points of a card left in hand. */
export const points = (c: Card) => (c.k === 'num' ? c.n! : isWild(c) ? 50 : 20);
export const handPoints = (h: readonly Card[]) => h.reduce((a, c) => a + points(c), 0);

/** Does `card` match the top card / current colour (ignoring the wild +4 restriction)? */
export function matches(card: Card, top: Card, color: number): boolean {
  if (isWild(card)) return true;
  if (card.c === color) return true;
  if (card.k === 'num') return top.k === 'num' && top.n === card.n;
  return card.k === top.k;
}

/** Ids of the cards in `hand` that may be played now. A wild +4 only when no card of the current colour is held. */
export function legalPlays(hand: readonly Card[], top: Card, color: number): string[] {
  const hasColor = hand.some((c) => c.c === color);
  return hand.filter((c) => (c.k === 'w4' ? !hasColor : matches(c, top, color))).map((c) => c.id);
}

export type CmEvent =
  | {
    type: 'play'; seat: Seat; card: Card; color: number;
    /** Next player drew (+2 / wild +4) and lost the turn. */
    penalty?: { seat: Seat; n: number };
    skipped?: Seat;
    reversed?: boolean;
    /** Down to one card: called it, or forgot and drew two. */
    called?: boolean;
    caught?: number;
  }
  | { type: 'draw'; seat: Seat; n: number; kept: boolean }
  | { type: 'pass'; seat: Seat };

export interface CmState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  hands: Card[][];
  deck: Card[];
  /** Top card last. */
  discard: Card[];
  /** Colour in force (a wild's chosen colour). */
  color: number;
  turn: Seat;
  dir: 1 | -1;
  /** 'drawn': the player drew a playable card and may play it or keep it. 'finish': a short pause before the result. */
  phase: 'play' | 'drawn' | 'finish' | 'over';
  drawn: string | null;
  /** Seats that called "last card!" and still hold one card. */
  called: boolean[];
  last: CmEvent | null;
  plays: number;
  reshuffles: number;
  winner: Seat;
  /** Consecutive turns with nothing to play and nothing to draw (ends a blocked game). */
  stuck: number;
}

export interface CmView {
  n: number;
  me: Seat;
  names: string[];
  hand: Card[];
  handCounts: number[];
  deckCount: number;
  discardCount: number;
  top: Card;
  color: number;
  turn: Seat;
  dir: 1 | -1;
  phase: CmState['phase'];
  /** The card I just drew and may play (null for everybody else). */
  drawn: string | null;
  called: boolean[];
  last: CmEvent | null;
  plays: number;
  reshuffles: number;
  winner: Seat;
  /** Ids of my cards I may play right now. */
  playable: string[];
  /** Everyone's hand, once the game is over. */
  reveal: Card[][] | null;
}

export type CmAction =
  | { type: 'play'; card: string; color?: number; call?: boolean }
  | { type: 'draw' }
  | { type: 'pass' };

/* ------------------------------------------------------------------ helpers */

const nextSeat = (s: { n: number; dir: 1 | -1 }, from: Seat) => (from + s.dir + s.n) % s.n;

/** Draws up to k cards for `seat` (mutates t). An empty deck takes the discards except the top. */
function drawCards(t: CmState, seat: Seat, k: number): Card[] {
  const got: Card[] = [];
  for (let i = 0; i < k; i++) {
    if (!t.deck.length && t.discard.length > 1) {
      const top = t.discard.pop()!;
      [t.deck, t.rng] = shuffle(t.discard, t.rng);
      t.discard = [top];
      t.reshuffles++;
    }
    const c = t.deck.shift();
    if (!c) break;
    t.hands[seat].push(c);
    got.push(c);
  }
  if (t.hands[seat].length !== 1) t.called[seat] = false;
  return got;
}

/** A blocked table (no plays and nothing to draw for a full round): the lowest hand in points wins. */
function blockedWinner(s: CmState): Seat {
  const pts = s.hands.map(handPoints);
  let best = 0;
  pts.forEach((p, i) => { if (p < pts[best] || (p === pts[best] && s.hands[i].length < s.hands[best].length)) best = i; });
  return best;
}

/* ------------------------------------------------------------------ engine */

export const colormatch: GameEngine<CmState, CmAction, CmView, {}> = {
  id: 'colormatch',
  counts: [2, 3, 4, 5, 6, 7, 8],
  coop: false,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    let rng = seed >>> 0;
    let deck: Card[];
    [deck, rng] = shuffle(makeDeck(), rng);
    const hands = Array.from({ length: n }, () => deck.splice(0, HAND));
    // the first card turned up is a number card: action and wild cards go back under the deck
    let first = deck.shift()!;
    while (first.k !== 'num') { deck.push(first); first = deck.shift()!; }
    let r: number;
    [r, rng] = nextRand(rng);
    return {
      n, players, rng, hands, deck, discard: [first], color: first.c,
      turn: Math.floor(r * n), dir: 1, phase: 'play', drawn: null, called: Array(n).fill(false),
      last: null, plays: 0, reshuffles: 0, winner: -1, stuck: 0,
    };
  },

  toAct: (s) => (s.phase === 'play' || s.phase === 'drawn' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play' && s.phase !== 'drawn') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const top = s.discard[s.discard.length - 1];

    if (a.type === 'draw') {
      if (s.phase !== 'play') throw new IllegalAction('already drew');
      const t = structuredClone(s);
      const [c] = drawCards(t, seat, 1);
      t.plays++;
      const kept = !!c && legalPlays(t.hands[seat], top, t.color).includes(c.id);
      t.last = { type: 'draw', seat, n: c ? 1 : 0, kept };
      if (kept) { t.phase = 'drawn'; t.drawn = c.id; t.stuck = 0; return t; }
      t.stuck = c ? 0 : t.stuck + 1;
      if (t.stuck >= t.n) { t.winner = blockedWinner(t); t.phase = 'finish'; return t; }
      t.turn = nextSeat(t, seat);
      return t;
    }

    if (a.type === 'pass') {
      if (s.phase !== 'drawn') throw new IllegalAction('draw first');
      const t = structuredClone(s);
      t.phase = 'play';
      t.drawn = null;
      t.plays++;
      t.last = { type: 'pass', seat };
      t.turn = nextSeat(t, seat);
      return t;
    }

    if (a.type !== 'play') throw new IllegalAction('bad action');
    const hand = s.hands[seat];
    const card = hand.find((c) => c.id === a.card);
    if (!card) throw new IllegalAction('card not in hand');
    if (s.phase === 'drawn' && card.id !== s.drawn) throw new IllegalAction('only the drawn card can be played');
    if (!legalPlays(hand, top, s.color).includes(card.id)) {
      throw new IllegalAction(card.k === 'w4' && matches(card, top, s.color) ? 'wild +4 only without the colour in hand' : 'card does not match');
    }
    let color = card.c;
    if (isWild(card)) {
      if (!Number.isInteger(a.color) || a.color! < 0 || a.color! >= COLORS.length) throw new IllegalAction('choose a colour');
      color = a.color!;
    }

    const t = structuredClone(s);
    t.hands[seat] = t.hands[seat].filter((c) => c.id !== card.id);
    t.discard.push(card);
    t.color = color;
    t.phase = 'play';
    t.drawn = null;
    t.plays++;
    t.stuck = 0;
    const ev: Extract<CmEvent, { type: 'play' }> = { type: 'play', seat, card, color };
    t.last = ev;

    if (!t.hands[seat].length) {
      t.winner = seat;
      t.phase = 'finish';
      return t;
    }
    if (t.hands[seat].length === 1) {
      if (a.call) { t.called[seat] = true; ev.called = true; }
      else ev.caught = drawCards(t, seat, 2).length;
    }

    let next = nextSeat(t, seat);
    if (card.k === 'rev') {
      if (t.n === 2) { ev.skipped = next; next = nextSeat(t, next); }
      else { t.dir = t.dir === 1 ? -1 : 1; ev.reversed = true; next = nextSeat(t, seat); }
    } else if (card.k === 'skip') {
      ev.skipped = next;
      next = nextSeat(t, next);
    } else if (card.k === 'd2' || card.k === 'w4') {
      ev.penalty = { seat: next, n: drawCards(t, next, card.k === 'd2' ? 2 : 4).length };
      ev.skipped = next;
      next = nextSeat(t, next);
    }
    t.turn = next;
    return t;
  },

  pending: (s) => (s.phase === 'finish' ? { delay: 1400 } : null),

  step(s) {
    if (s.phase !== 'finish') return s;
    return { ...structuredClone(s), phase: 'over' };
  },

  view(s, seat) {
    const player = seat >= 0 && seat < s.n;
    const top = s.discard[s.discard.length - 1];
    const myTurn = player && seat === s.turn;
    let playable: string[] = [];
    if (myTurn && s.phase === 'play') playable = legalPlays(s.hands[seat], top, s.color);
    else if (myTurn && s.phase === 'drawn' && s.drawn) playable = [s.drawn];
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: player ? structuredClone(s.hands[seat]) : [],
      handCounts: s.hands.map((h) => h.length),
      deckCount: s.deck.length,
      discardCount: s.discard.length,
      top: structuredClone(top),
      color: s.color,
      turn: s.turn,
      dir: s.dir,
      phase: s.phase,
      drawn: myTurn ? s.drawn : null,
      called: s.called.slice(),
      last: s.last ? structuredClone(s.last) : null,
      plays: s.plays,
      reshuffles: s.reshuffles,
      winner: s.phase === 'over' || s.phase === 'finish' ? s.winner : -1,
      playable,
      reveal: s.phase === 'over' ? structuredClone(s.hands) : null,
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const pts = s.hands.map(handPoints);
    return {
      winners: [s.winner],
      scores: pts,
      detail: { points: pts.reduce((a, p, i) => (i === s.winner ? a : a + p), 0) },
    };
  },

  bot(v, _seat, rand) {
    return botMove(v, rand);
  },
};

/* ------------------------------------------------------------------ bot
 * Greedy from the bot's own view: dump high-value cards, stay in the colour it holds most of, keep wilds for
 * when nothing else fits, and hit the next player with skips and draws when they are close to going out.
 * It forgets to call "last card!" now and then.
 */

/** The colour I hold most of (by count, then points); random when I hold only wilds. */
export function bestColor(hand: readonly Card[], rand: () => number): number {
  const cnt = COLORS.map((_, c) => hand.filter((x) => x.c === c).length * 100 + handPoints(hand.filter((x) => x.c === c)));
  const top = Math.max(...cnt);
  if (top === 0) return Math.floor(rand() * COLORS.length);
  return cnt.indexOf(top);
}

export function botMove(v: CmView, rand: () => number): CmAction {
  const legal = v.hand.filter((c) => v.playable.includes(c.id));
  const call = () => v.hand.length === 2 && rand() > 0.04;
  const play = (c: Card): CmAction => {
    const rest = v.hand.filter((x) => x.id !== c.id);
    return isWild(c) ? { type: 'play', card: c.id, color: bestColor(rest, rand), call: call() } : { type: 'play', card: c.id, call: call() };
  };

  if (v.phase === 'drawn') return legal.length ? play(legal[0]) : { type: 'pass' };
  if (!legal.length) return { type: 'draw' };

  const next = (v.me + v.dir + v.n) % v.n;
  const nextCount = v.handCounts[next];
  const threat = nextCount <= 1 ? 1.6 : nextCount <= 2 ? 1 : nextCount <= 4 ? 0.35 : 0;
  const inColor = (c: number) => v.hand.filter((x) => x.c === c).length;

  let best = legal[0], bestScore = -Infinity;
  for (const c of legal) {
    let score = points(c) * 0.12;
    if (c.k === 'num') { /* plain */ }
    else if (c.k === 'skip' || c.k === 'rev') score += 1 + threat * 6;
    else if (c.k === 'd2') score += 1.5 + threat * 9;
    else if (c.k === 'wild') score += -9 + (legal.length === 1 ? 9 : 0);
    else if (c.k === 'w4') score += -7 + threat * 12 + (legal.length === 1 ? 9 : 0);
    // stay in (or switch to) the colour I'm strong in
    if (c.c >= 0) score += 0.7 * (inColor(c.c) - 1) - (c.c !== v.color ? 0.7 * (inColor(v.color) - inColor(c.c)) : 0);
    score += rand() * 0.8;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return play(best);
}
