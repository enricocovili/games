import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { italianDeck, itRank, itSuit } from '../../core/cards';
import { shuffle } from '../../core/rng';

/**
 * Scopa (classic rules, 40-card Italian deck), 2 players or 4 in two teams
 * (partners opposite: seats 0 & 2 vs 1 & 3). Sides are always `seat % 2`.
 */

export const TARGET = 11;
export const SETTEBELLO = 'd7';
/** Primiera values per rank (1..10). */
export const PRIMIERA: Record<number, number> = { 7: 21, 6: 18, 1: 16, 5: 15, 4: 14, 3: 13, 2: 12, 8: 10, 9: 10, 10: 10 };

export interface ScopaAction { card: string; take: string[] }

export interface Capture { seat: Seat; card: string; take: string[]; scopa: boolean }

export interface SideTally {
  cards: number;
  denari: number;
  settebello: boolean;
  /** Primiera total; 0 when the side is missing a suit. */
  primiera: number;
  scope: number;
  /** Points earned this hand. */
  points: number;
}

export interface HandSummary {
  hand: number;
  sides: SideTally[];
  /** Which side took each point (null = tie / nobody). */
  award: { carte: number | null; denari: number | null; settebello: number | null; primiera: number | null };
  /** Running totals after this hand. */
  totals: number[];
  /** Side that collected the cards left on the table at the end (null if none were left). */
  sweptBy: number | null;
  swept: number;
}

export interface ScopaState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  handNo: number;
  dealer: Seat;
  deck: string[];
  hands: string[][];
  table: string[];
  /** Captured cards per side. */
  piles: string[][];
  /** Cards that made a scopa, per side (shown sticking out of the pile). */
  scope: string[][];
  turn: Seat;
  lastCapturer: number | null;
  /** A capture being shown before the cards move to the pile. */
  capture: Capture | null;
  /** The last card laid on the table without capturing (for UI highlighting). */
  laid: { seat: Seat; card: string } | null;
  scores: number[];
  summary: HandSummary | null;
  phase: 'play' | 'capture' | 'deal' | 'summary' | 'over';
}

export interface ScopaView {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  table: string[];
  deckCount: number;
  turn: Seat;
  dealer: Seat;
  handNo: number;
  phase: ScopaState['phase'];
  capture: Capture | null;
  laid: ScopaState['laid'];
  /** Per side (side = seat % 2). */
  pileCounts: number[];
  scope: string[][];
  /** Every captured card so far this hand (public: captures happen face up). */
  gone: string[];
  lastCapturer: number | null;
  scores: number[];
  target: number;
  teams: Seat[][] | null;
  summary: HandSummary | null;
}

const teamsFor = (n: number): Seat[][] | null => (n === 4 ? [[0, 2], [1, 3]] : null);
export const sideOf = (seat: Seat) => seat % 2;

/* ------------------------------------------------------------ helpers */

/**
 * Legal capture sets for `card` on `table`. Same-rank single cards take
 * precedence (one option per matching card); otherwise every subset whose
 * ranks sum to the card's rank. Empty array = no capture, the card is laid.
 */
export function captureOptions(table: readonly string[], card: string): string[][] {
  const r = itRank(card);
  const singles = table.filter((c) => itRank(c) === r);
  if (singles.length) return singles.map((c) => [c]);
  const out: string[][] = [];
  const cur: string[] = [];
  const dfs = (i: number, left: number) => {
    if (left === 0) { if (cur.length >= 2) out.push(cur.slice()); return; }
    for (let j = i; j < table.length; j++) {
      const v = itRank(table[j]);
      if (v > left) continue;
      cur.push(table[j]);
      dfs(j + 1, left - v);
      cur.pop();
    }
  };
  dfs(0, r);
  return out;
}

/** All legal actions for a hand against a table. */
export function legalActions(hand: readonly string[], table: readonly string[]): ScopaAction[] {
  const out: ScopaAction[] = [];
  for (const card of hand) {
    const opts = captureOptions(table, card);
    if (opts.length) for (const take of opts) out.push({ card, take });
    else out.push({ card, take: [] });
  }
  return out;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((c) => b.includes(c));

export function primieraOf(cards: readonly string[]): number {
  let total = 0;
  for (const s of ['d', 'c', 's', 'b']) {
    let best = 0;
    for (const c of cards) if (itSuit(c) === s) best = Math.max(best, PRIMIERA[itRank(c)]);
    if (!best) return 0;
    total += best;
  }
  return total;
}

/** Score a finished hand. `piles` and `scope` are per side. */
export function scoreHand(piles: string[][], scope: string[][]): Omit<HandSummary, 'hand' | 'totals' | 'sweptBy' | 'swept'> {
  const sides: SideTally[] = piles.map((p, i) => ({
    cards: p.length,
    denari: p.filter((c) => itSuit(c) === 'd').length,
    settebello: p.includes(SETTEBELLO),
    primiera: primieraOf(p),
    scope: scope[i].length,
    points: scope[i].length,
  }));
  const better = (f: (t: SideTally) => number): number | null => {
    const a = f(sides[0]), b = f(sides[1]);
    return a === b ? null : a > b ? 0 : 1;
  };
  const award = {
    carte: better((t) => t.cards),
    denari: better((t) => t.denari),
    settebello: sides[0].settebello ? 0 : sides[1].settebello ? 1 : null,
    primiera: better((t) => t.primiera),
  };
  for (const k of ['carte', 'denari', 'settebello', 'primiera'] as const) {
    const w = award[k];
    if (w !== null) sides[w].points++;
  }
  return { sides, award };
}

/* ------------------------------------------------------------ dealing */

function dealHand(t: ScopaState) {
  for (;;) {
    const [deck, rng] = shuffle(italianDeck(), t.rng);
    t.rng = rng;
    const table = deck.splice(deck.length - 4, 4);
    if (table.filter((c) => itRank(c) === 10).length >= 3) continue; // re-deal on 3+ kings
    t.deck = deck;
    t.table = table;
    break;
  }
  t.hands = Array.from({ length: t.n }, () => []);
  dealRound(t);
  t.piles = [[], []];
  t.scope = [[], []];
  t.lastCapturer = null;
  t.capture = null;
  t.laid = null;
  t.turn = (t.dealer + 1) % t.n;
  t.phase = 'play';
}

function dealRound(t: ScopaState) {
  for (let r = 0; r < 3; r++) for (let i = 1; i <= t.n; i++) t.hands[(t.dealer + i) % t.n].push(t.deck.pop()!);
}

/** After a play has been fully resolved: next turn, next round, or end of hand. */
function advance(t: ScopaState, seat: Seat) {
  if (t.hands.some((h) => h.length)) {
    t.turn = (seat + 1) % t.n;
    t.phase = 'play';
    return;
  }
  if (t.deck.length) {
    t.turn = (seat + 1) % t.n;
    t.phase = 'deal';
    return;
  }
  // End of hand: what's left on the table goes to the last side that captured.
  let sweptBy: number | null = null;
  const swept = t.table.length;
  if (t.table.length && t.lastCapturer !== null) {
    sweptBy = t.lastCapturer;
    t.piles[sweptBy].push(...t.table);
    t.table = [];
  }
  const sc = scoreHand(t.piles, t.scope);
  t.scores = t.scores.map((v, i) => v + sc.sides[i].points);
  t.summary = { ...sc, hand: t.handNo, totals: t.scores.slice(), sweptBy, swept };
  t.phase = 'summary';
}

const matchOver = (scores: number[]) => Math.max(...scores) >= TARGET && scores[0] !== scores[1];

/* ------------------------------------------------------------ engine */

export const scopa: GameEngine<ScopaState, ScopaAction, ScopaView, {}> = {
  id: 'scopa',
  counts: [2, 4],
  coop: false,
  teams: teamsFor,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const s: ScopaState = {
      n, players, rng: seed >>> 0, handNo: 1, dealer: n - 1, deck: [], hands: [], table: [], piles: [[], []], scope: [[], []],
      turn: 0, lastCapturer: null, capture: null, laid: null, scores: [0, 0], summary: null, phase: 'play',
    };
    dealHand(s);
    return s;
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a.card !== 'string' || !Array.isArray(a.take)) throw new IllegalAction('bad action');
    const hand = s.hands[seat];
    if (!hand.includes(a.card)) throw new IllegalAction('card not in hand');
    if (a.take.some((c) => typeof c !== 'string') || new Set(a.take).size !== a.take.length) throw new IllegalAction('bad capture');
    const opts = captureOptions(s.table, a.card);
    if (opts.length === 0) {
      if (a.take.length) throw new IllegalAction('nothing to capture');
    } else if (!opts.some((o) => sameSet(o, a.take))) {
      throw new IllegalAction(a.take.length ? 'illegal capture' : 'you must capture');
    }
    const t = structuredClone(s);
    t.hands[seat] = hand.filter((c) => c !== a.card);
    t.laid = null;
    if (!a.take.length) {
      t.table.push(a.card);
      t.laid = { seat, card: a.card };
      advance(t, seat);
      return t;
    }
    const lastPlay = t.deck.length === 0 && t.hands.every((h) => h.length === 0);
    const scopa = !lastPlay && t.table.length === a.take.length;
    t.capture = { seat, card: a.card, take: a.take.slice(), scopa };
    t.phase = 'capture';
    return t;
  },

  pending(s) {
    if (s.phase === 'capture') return { delay: s.capture?.scopa ? 1500 : 1000 };
    if (s.phase === 'deal') return { delay: 600 };
    if (s.phase === 'summary') return { delay: 5000 };
    return null;
  },

  step(s) {
    const t = structuredClone(s);
    if (s.phase === 'capture' && t.capture) {
      const { seat, card, take, scopa } = t.capture;
      const side = sideOf(seat);
      t.table = t.table.filter((c) => !take.includes(c));
      t.piles[side].push(card, ...take);
      if (scopa) t.scope[side].push(card);
      t.lastCapturer = side;
      t.capture = null;
      advance(t, seat);
      return t;
    }
    if (s.phase === 'deal') {
      dealRound(t);
      t.laid = null;
      t.phase = 'play';
      return t;
    }
    if (s.phase === 'summary') {
      if (matchOver(t.scores)) { t.phase = 'over'; return t; }
      t.handNo++;
      t.dealer = (t.dealer + 1) % t.n;
      t.summary = null;
      dealHand(t);
      return t;
    }
    return s;
  },

  view(s, seat) {
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: seat >= 0 ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      table: s.table.slice(),
      deckCount: s.deck.length,
      turn: s.turn,
      dealer: s.dealer,
      handNo: s.handNo,
      phase: s.phase,
      capture: s.capture ? structuredClone(s.capture) : null,
      laid: s.laid ? { ...s.laid } : null,
      pileCounts: s.piles.map((p) => p.length),
      scope: s.scope.map((x) => x.slice()),
      gone: s.piles.flat(),
      lastCapturer: s.lastCapturer,
      scores: s.scores.slice(),
      target: TARGET,
      teams: teamsFor(s.n),
      summary: s.summary ? structuredClone(s.summary) : null,
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const win = s.scores[0] > s.scores[1] ? 0 : 1;
    const winners = Array.from({ length: s.n }, (_, i) => i).filter((i) => sideOf(i) === win);
    return { winners, scores: Array.from({ length: s.n }, (_, i) => s.scores[sideOf(i)]) };
  },

  bot(v, seat, rand) {
    return chooseAction(v, seat, rand);
  },
};

/* ------------------------------------------------------------ bot */

/** Value of capturing a card (beyond the scopa bonus). */
function cardValue(c: string): number {
  if (c === SETTEBELLO) return 14;
  const r = itRank(c);
  let v = 1;
  if (itSuit(c) === 'd') v += 1.4;
  if (r === 7) v += 4;
  else if (r === 6) v += 1.6;
  else if (r === 1) v += 1;
  return v;
}

export function chooseAction(v: ScopaView, seat: Seat, rand: () => number): ScopaAction {
  const acts = legalActions(v.hand, v.table);
  if (acts.length === 1) return acts[0];

  // Cards we cannot see: not in my hand, not on the table, not captured yet.
  const known = new Set([...v.hand, ...v.table, ...v.gone]);
  const unseen = ['d', 'c', 's', 'b'].flatMap((s) => Array.from({ length: 10 }, (_, i) => s + (i + 1))).filter((c) => !known.has(c));
  const next = (seat + 1) % v.n;
  const oppHand = v.handCounts[next];
  const deckLeft = v.deckCount;
  const cardsLeftAfter = v.handCounts.reduce((a, b) => a + b, 0) - 1 + deckLeft;
  const lastPlay = cardsLeftAfter === 0;
  // Chance the next player (always an opponent) holds at least one card of rank r.
  const pHolds = (r: number) => {
    const k = unseen.filter((c) => itRank(c) === r).length;
    const u = unseen.length;
    if (!k || !oppHand || !u) return 0;
    let pNone = 1;
    for (let i = 0; i < oppHand; i++) pNone *= Math.max(0, (u - k - i) / (u - i));
    return 1 - pNone;
  };

  let best = acts[0], bestScore = -Infinity;
  for (const a of acts) {
    let score = 0;
    const after = v.table.filter((c) => !a.take.includes(c));
    if (a.take.length) {
      score += cardValue(a.card) + a.take.reduce((x, c) => x + cardValue(c), 0);
      if (after.length === 0 && !lastPlay) score += 20;
      score += 0.5; // capturing anything keeps "last capture" and cards
    } else {
      after.push(a.card);
      // Exposing a valuable card: the opponent may take it.
      score -= cardValue(a.card) * (0.4 + pHolds(itRank(a.card)));
      // Prefer laying low cards (harder to combine into captures for the opponent).
      score -= itRank(a.card) * 0.05;
    }
    if (!lastPlay && after.length) {
      // Scopa risk: the opponent clears the table with one card.
      const sum = after.reduce((x, c) => x + itRank(c), 0);
      if (sum <= 10) {
        score -= 18 * pHolds(sum);
      }
      // Valuable cards left within reach.
      for (const c of after) {
        const cv = cardValue(c);
        if (cv > 2) score -= cv * 0.6 * pHolds(itRank(c));
      }
    }
    score += rand() * 0.05;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}
