import { GameEngine, GameResult, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { italianDeck, itRank } from '../../core/cards';
import { shuffle } from '../../core/rng';

/*
 * Sette e mezzo. Points are kept in halves so everything stays integer: a figure is 1, a 7 is 14, 7½ is 15.
 * The bank rotates one seat to the left every hand (skipping broke players).
 */

/* ------------------------------------------------------------------ constants */

/** Re di denari: the wild card. */
export const MATTA = 'd10';
/** 7½ in halves. */
export const TOP = 15;
/** Values the matta may take, best first (halves). */
const MATTA_VALUES = [14, 12, 10, 8, 6, 4, 2, 1];

/* ------------------------------------------------------------------ types */

export interface SmOptions {
  /** Hands in the match (the bank rotates every hand). */
  hands: number;
  /** Starting chips. */
  start: number;
  minBet: number;
  maxBet: number;
}

export type SmAction = { t: 'bet'; amount: number } | { t: 'card' } | { t: 'stand' };

/** out = no chips at the start of the hand; wait = still to play; stand / bust = done. */
export type SeatSt = 'out' | 'wait' | 'stand' | 'bust';

export type Phase = 'bet' | 'play' | 'bank' | 'show' | 'over';

export interface SeatOutcome {
  /** null for the banker and players not in the hand. */
  res: 'win' | 'lose' | null;
  /** Chips won (+) or lost (−) this hand. */
  delta: number;
  /** Final points in halves (null if not in the hand). */
  pts: number | null;
  natural: boolean;
  bust: boolean;
  /** Winner the bank could not pay in full. */
  short: boolean;
}

export interface HandSummary {
  seats: SeatOutcome[];
  bankerBust: boolean;
  /** The bank ran out of chips paying the winners ("banco saltato"). */
  broke: boolean;
}

export interface SmState {
  n: number;
  players: PlayerInfo[];
  opts: SmOptions;
  rng: number;
  handNo: number;
  banker: Seat;
  chips: number[];
  deck: string[];
  /** cards[i][0] is the face-down card. */
  cards: string[][];
  /** Chips on the table in front of each punter. */
  bets: number[];
  /** Bet placed this hand (kept after a bust, for the summary). */
  stake: number[];
  st: SeatSt[];
  revealed: boolean[];
  turn: Seat;
  phase: Phase;
  summary: HandSummary | null;
  places: number[] | null;
}

export interface Legal {
  minBet: number;
  maxBet: number;
  canCard: boolean;
}

export interface SmView {
  n: number;
  me: Seat;
  names: string[];
  handNo: number;
  hands: number;
  minBet: number;
  maxBet: number;
  banker: Seat;
  chips: number[];
  bets: number[];
  stake: number[];
  /** Face-down cards are null unless they are mine or revealed. */
  cards: (string | null)[][];
  st: SeatSt[];
  revealed: boolean[];
  deckCount: number;
  turn: Seat;
  phase: Phase;
  legal: Legal | null;
  summary: HandSummary | null;
  places: number[] | null;
}

/* ------------------------------------------------------------------ scoring */

/** Value of one card in halves, the matta counted as a figure. */
export const cardHalves = (c: string) => {
  const r = itRank(c);
  return r >= 8 ? 1 : r * 2;
};

const bestMatta = (base: number) => MATTA_VALUES.find((v) => base + v <= TOP) ?? 1;

/** Best value of a hand in halves: the matta takes whatever value helps most (½ or 1–7). Above 15 is bust. */
export function handValue(cards: readonly string[]): number {
  let base = 0, matta = false;
  for (const c of cards) {
    if (c === MATTA) matta = true;
    else base += cardHalves(c);
  }
  return matta ? base + bestMatta(base) : base;
}

/** The value the matta takes in this hand (halves), or null without it. */
export function mattaValue(cards: readonly string[]): number | null {
  if (!cards.includes(MATTA)) return null;
  const base = cards.reduce((a, c) => (c === MATTA ? a : a + cardHalves(c)), 0);
  return bestMatta(base);
}

export const isBust = (cards: readonly string[]) => handValue(cards) > TOP;
/** Sette e mezzo with the first two cards. */
export const isNatural = (cards: readonly string[]) => cards.length === 2 && handValue(cards) === TOP;

/** "7½", "½", "4". */
export const fmtPts = (h: number) => (h === 1 ? '½' : h % 2 ? `${(h - 1) / 2}½` : `${h / 2}`);

/** Does the banker beat (or tie) the punter? A punter's natural only loses to a banker's natural. */
export function bankerWins(bPts: number, bNat: boolean, pPts: number, pNat: boolean): boolean {
  if (bPts > TOP) return false;
  if (pNat && !bNat) return false;
  return bPts >= pPts;
}

/* ------------------------------------------------------------------ helpers */

const clone = <T>(x: T): T => structuredClone(x);

function nextWithChips(s: SmState, from: Seat): Seat {
  for (let k = 1; k <= s.n; k++) {
    const i = (from + k) % s.n;
    if (s.chips[i] > 0) return i;
  }
  return from;
}

/** Punters in playing order (left of the banker), only those in the hand. */
function punters(s: { n: number; banker: Seat; st: SeatSt[] }): Seat[] {
  const out: Seat[] = [];
  for (let k = 1; k < s.n; k++) {
    const i = (s.banker + k) % s.n;
    if (s.st[i] !== 'out') out.push(i);
  }
  return out;
}

export function legalFor(s: SmState, seat: Seat): Legal | null {
  if (seat !== s.turn) return null;
  if (s.phase === 'bet') {
    const c = s.chips[seat];
    return { minBet: Math.min(s.opts.minBet, c), maxBet: Math.min(s.opts.maxBet, c), canCard: false };
  }
  if (s.phase === 'play' || s.phase === 'bank') return { minBet: 0, maxBet: 0, canCard: s.deck.length > 0 };
  return null;
}

function startHand(s: SmState, first: boolean) {
  s.handNo++;
  if (!first) s.banker = nextWithChips(s, s.banker);
  const n = s.n;
  s.st = s.chips.map((c) => (c > 0 ? 'wait' : 'out'));
  s.bets = new Array(n).fill(0);
  s.stake = new Array(n).fill(0);
  s.revealed = new Array(n).fill(false);
  s.summary = null;
  const [deck, rng] = shuffle(italianDeck(), s.rng);
  s.rng = rng;
  s.cards = Array.from({ length: n }, () => [] as string[]);
  for (let k = 1; k <= n; k++) {
    const i = (s.banker + k) % n;
    if (s.st[i] !== 'out') s.cards[i].push(deck.pop()!);
  }
  s.deck = deck;
  s.phase = 'bet';
  s.turn = punters(s)[0];
}

/** After a punter finishes: next punter, the banker, or straight to the showdown. */
function nextPunter(s: SmState) {
  const order = punters(s);
  const next = order.find((i) => s.st[i] === 'wait');
  if (next !== undefined) {
    s.turn = next;
    s.phase = 'bet';
    return;
  }
  if (order.some((i) => s.st[i] === 'stand')) {
    s.turn = s.banker;
    s.phase = 'bank';
    s.revealed[s.banker] = true;
    return;
  }
  settle(s); // everybody bust: the bank keeps it all
}

/** Seat stops drawing: auto-stand on 7½ or an empty deck. */
function afterCard(s: SmState, seat: Seat) {
  const cards = s.cards[seat];
  const v = handValue(cards);
  const isBanker = seat === s.banker;
  if (v > TOP) {
    s.st[seat] = 'bust';
    s.revealed[seat] = true;
    if (isBanker) return settle(s);
    s.chips[s.banker] += s.bets[seat];
    s.bets[seat] = 0;
    return nextPunter(s);
  }
  if (v === TOP || s.deck.length === 0) stand(s, seat);
}

function stand(s: SmState, seat: Seat) {
  s.st[seat] = 'stand';
  if (seat === s.banker) settle(s);
  else nextPunter(s);
}

function settle(s: SmState) {
  const n = s.n;
  for (let i = 0; i < n; i++) if (s.st[i] !== 'out') s.revealed[i] = true;
  const b = s.banker;
  const bPts = handValue(s.cards[b]);
  const bNat = isNatural(s.cards[b]);
  const bankerBust = bPts > TOP;
  const seats: SeatOutcome[] = s.cards.map((c, i) => ({
    res: null, delta: 0,
    pts: s.st[i] === 'out' ? null : handValue(c),
    natural: s.st[i] !== 'out' && isNatural(c),
    bust: s.st[i] === 'bust',
    short: false,
  }));
  const order = punters(s);
  // busted punters already paid the bank
  for (const i of order) if (s.st[i] === 'bust') { seats[i].res = 'lose'; seats[i].delta = -s.stake[i]; }
  // losers pay first, then the bank pays winners in playing order as far as it can
  const standing = order.filter((i) => s.st[i] === 'stand');
  const winners: Seat[] = [];
  for (const i of standing) {
    if (bankerWins(bPts, bNat, seats[i].pts!, seats[i].natural)) {
      s.chips[b] += s.bets[i];
      s.bets[i] = 0;
      seats[i].res = 'lose';
      seats[i].delta = -s.stake[i];
    } else winners.push(i);
  }
  let broke = false;
  for (const i of winners) {
    const due = s.stake[i] * (seats[i].natural ? 2 : 1);
    const pay = Math.min(due, s.chips[b]);
    s.chips[b] -= pay;
    s.chips[i] += s.bets[i] + pay;
    s.bets[i] = 0;
    seats[i].res = 'win';
    seats[i].delta = pay;
    if (pay < due) { seats[i].short = true; broke = true; }
  }
  seats[b].delta = -seats.reduce((a, o, i) => (i === b ? a : a + o.delta), 0);
  s.summary = { seats, bankerBust, broke };
  s.turn = -1;
  s.phase = 'show';
}

function matchOver(s: SmState): boolean {
  const alive = s.chips.filter((x) => x > 0).length;
  if (alive <= 1 || s.handNo >= s.opts.hands) return true;
  const humans = s.players.map((p, i) => (p.bot ? -1 : i)).filter((i) => i >= 0);
  return humans.length > 0 && humans.every((i) => s.chips[i] === 0);
}

function computePlaces(chips: number[]): number[] {
  // equal chips share a place
  return chips.map((c) => 1 + chips.filter((x) => x > c).length);
}

/* ------------------------------------------------------------------ engine */

export const defaultSmOptions = (n: number): SmOptions => ({
  hands: n <= 3 ? 3 * n : 2 * n,
  start: 100,
  minBet: 5,
  maxBet: 50,
});

export const setteemezzo: GameEngine<SmState, SmAction, SmView, SmOptions> = {
  id: 'setteemezzo',
  counts: [2, 3, 4, 5, 6, 7, 8],
  coop: false,
  defaultOptions: defaultSmOptions,

  setup({ players, seed, options }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const opts = { ...defaultSmOptions(n), ...(options ?? {}) };
    const s: SmState = {
      n, players, opts, rng: seed >>> 0, handNo: 0, banker: (seed >>> 0) % n,
      chips: new Array(n).fill(opts.start), deck: [], cards: [], bets: [], stake: [], st: [], revealed: [],
      turn: -1, phase: 'bet', summary: null, places: null,
    };
    startHand(s, true);
    return s;
  },

  toAct: (s) => ((s.phase === 'bet' || s.phase === 'play' || s.phase === 'bank') && s.turn >= 0 ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'bet' && s.phase !== 'play' && s.phase !== 'bank') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const L = legalFor(s, seat)!;
    const t = clone(s);
    if (s.phase === 'bet') {
      if (a.t !== 'bet') throw new IllegalAction('place your bet first');
      const x = a.amount;
      if (typeof x !== 'number' || !Number.isInteger(x)) throw new IllegalAction('bad amount');
      if (x < L.minBet || x > L.maxBet) throw new IllegalAction(`bet must be between ${L.minBet} and ${L.maxBet}`);
      t.chips[seat] -= x;
      t.bets[seat] = x;
      t.stake[seat] = x;
      t.phase = 'play';
      return t;
    }
    if (a.t === 'card') {
      if (!L.canCard) throw new IllegalAction('no cards left');
      t.cards[seat].push(t.deck.pop()!);
      afterCard(t, seat);
    } else if (a.t === 'stand') {
      stand(t, seat);
    } else throw new IllegalAction('unknown action');
    return t;
  },

  pending: (s) => (s.phase === 'show' ? { delay: 3800 } : null),

  step(s) {
    if (s.phase !== 'show') return s;
    const t = clone(s);
    if (matchOver(t)) {
      t.phase = 'over';
      t.places = computePlaces(t.chips);
    } else startHand(t, false);
    return t;
  },

  view(s, seat) {
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      handNo: s.handNo,
      hands: s.opts.hands,
      minBet: s.opts.minBet,
      maxBet: s.opts.maxBet,
      banker: s.banker,
      chips: s.chips.slice(),
      bets: s.bets.slice(),
      stake: s.stake.slice(),
      cards: s.cards.map((h, i) => h.map((c, k) => (k > 0 || i === seat || s.revealed[i] ? c : null))),
      st: s.st.slice(),
      revealed: s.revealed.slice(),
      deckCount: s.deck.length,
      turn: s.turn,
      phase: s.phase,
      legal: seat >= 0 ? legalFor(s, seat) : null,
      summary: s.summary ? clone(s.summary) : null,
      places: s.places ? s.places.slice() : null,
    };
  },

  result(s): GameResult | null {
    if (s.phase !== 'over' || !s.places) return null;
    const winners = s.places.map((p, i) => (p === 1 ? i : -1)).filter((i) => i >= 0);
    const detail: Record<string, number> = { hands: s.handNo };
    s.places.forEach((p, i) => (detail[`place${i}`] = p));
    return { winners, scores: s.chips.slice(), detail };
  },

  bot: (v, seat, rand) => botDecide(v, seat, rand),
};

/* ------------------------------------------------------------------ bot */

/** Cards this seat cannot see: the deck plus everyone's face-down cards. */
export function unseen(v: SmView): string[] {
  const seen = new Set<string>();
  for (const h of v.cards) for (const c of h) if (c) seen.add(c);
  return italianDeck().filter((c) => !seen.has(c));
}

function botBet(v: SmView, seat: Seat, rand: () => number): SmAction {
  const L = v.legal!;
  const first = v.cards[seat][0]!;
  const r = itRank(first);
  // matta and 7 are the cards that make sette e mezzo; figures are a fine start too
  const f = first === MATTA ? 0.9 : r === 7 ? 0.65 : r >= 8 ? 0.4 : r === 6 ? 0.2 : r <= 2 ? 0.3 : 0.15;
  let x = L.minBet + (f + (rand() - 0.5) * 0.2) * (L.maxBet - L.minBet);
  // last hand and behind: go for it
  const leader = Math.max(...v.chips.map((c, i) => c + v.bets[i]));
  if (v.handNo >= v.hands && v.chips[seat] < leader) x = L.maxBet;
  x = Math.round(x / 5) * 5;
  return { t: 'bet', amount: Math.max(L.minBet, Math.min(L.maxBet, x)) };
}

/** Punter: stand threshold depends on the bust risk given the cards still hidden. */
function botPunter(v: SmView, seat: Seat, rand: () => number): SmAction {
  const L = v.legal!;
  const mine = v.cards[seat] as string[];
  const cur = handValue(mine);
  if (!L.canCard) return { t: 'stand' };
  const pool = unseen(v);
  if (!pool.length) return { t: 'stand' };
  const bust = pool.filter((c) => handValue([...mine, c]) > TOP).length / pool.length;
  if (cur <= 8) return { t: 'card' };
  const thr = cur === 9 ? 0.62 : cur === 10 ? 0.5 : cur === 11 ? 0.36 : cur === 12 ? 0.22 : 0.08;
  return bust < thr + (rand() - 0.5) * 0.06 ? { t: 'card' } : { t: 'stand' };
}

interface Cand { pts: number; nat: boolean; w: number }

/**
 * Banker: estimate each standing punter's hidden card from the cards still unseen (they did not bust, and
 * most players stand on 4½ or more), then compare standing with drawing by a small expectimax over totals.
 */
function botBanker(v: SmView, seat: Seat): SmAction {
  const L = v.legal!;
  const mine = v.cards[seat] as string[];
  if (!L.canCard) return { t: 'stand' };
  const pool = unseen(v);
  if (!pool.length) return { t: 'stand' };
  const opp: { stake: number; cands: Cand[] }[] = [];
  for (let i = 0; i < v.n; i++) {
    if (i === seat || v.st[i] !== 'stand') continue;
    const vis = v.cards[i].filter((c): c is string => c !== null);
    const known = v.cards[i][0] !== null;
    let cands: Cand[];
    if (known) cands = [{ pts: handValue(vis), nat: isNatural(vis), w: 1 }];
    else {
      cands = [];
      for (const h of pool) {
        const hand = [h, ...vis];
        const p = handValue(hand);
        if (p > TOP) continue;
        cands.push({ pts: p, nat: isNatural(hand), w: p < 9 ? 0.15 : 1 });
      }
      if (!cands.length) cands = [{ pts: handValue(vis) + 1, nat: false, w: 1 }];
    }
    const tw = cands.reduce((a, c) => a + c.w, 0);
    cands.forEach((c) => (c.w /= tw));
    opp.push({ stake: v.stake[i], cands });
  }
  if (!opp.length) return { t: 'stand' };

  const standEV = (b: number, bNat: boolean) => {
    let ev = 0;
    for (const o of opp) for (const c of o.cands) ev += c.w * (bankerWins(b, bNat, c.pts, c.nat) ? o.stake : -o.stake * (c.nat ? 2 : 1));
    return ev;
  };
  const bustEV = -opp.reduce((a, o) => a + o.cands.reduce((x, c) => x + c.w * o.stake * (c.nat ? 2 : 1), 0), 0);

  // expectimax over (base without matta, has matta), drawing from the unseen pool with replacement
  const hasM = mine.includes(MATTA);
  const baseOf = (cs: string[]) => cs.reduce((a, c) => (c === MATTA ? a : a + cardHalves(c)), 0);
  const total = (base: number, m: boolean) => (m ? base + bestMatta(base) : base);
  const memo = new Map<number, number>();
  const value = (base: number, m: boolean): number => {
    const tot = total(base, m);
    if (tot > TOP) return bustEV;
    const key = base * 2 + (m ? 1 : 0);
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const st = standEV(tot, false);
    const r = tot === TOP ? st : Math.max(st, hitEV(base, m));
    memo.set(key, r);
    return r;
  };
  const hitEV = (base: number, m: boolean): number => {
    const draws = m ? pool.filter((c) => c !== MATTA) : pool;
    if (!draws.length) return -Infinity;
    let ev = 0;
    for (const c of draws) ev += c === MATTA ? value(base, true) : value(base + cardHalves(c), m);
    return ev / draws.length;
  };
  const base = baseOf(mine);
  const curTot = total(base, hasM);
  const standNow = standEV(curTot, isNatural(mine));
  // the first draw can make a natural, which beats a punter's natural
  let drawNow = 0;
  const draws = hasM ? pool.filter((c) => c !== MATTA) : pool;
  for (const c of draws) {
    const nb = c === MATTA ? base : base + cardHalves(c);
    const nm = hasM || c === MATTA;
    if (mine.length === 1 && total(nb, nm) === TOP) drawNow += standEV(TOP, true);
    else drawNow += value(nb, nm);
  }
  drawNow /= draws.length;
  return drawNow > standNow ? { t: 'card' } : { t: 'stand' };
}

function botDecide(v: SmView, seat: Seat, rand: () => number): SmAction {
  if (!v.legal) return { t: 'stand' };
  if (v.phase === 'bet') return botBet(v, seat, rand);
  if (v.phase === 'bank') return botBanker(v, seat);
  return botPunter(v, seat, rand);
}
