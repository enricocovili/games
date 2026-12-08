import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { face, frenchDeck, frRank, frSuit, isJoker } from '../../core/cards';
import { shuffle } from '../../core/rng';
import { Meld, MeldRules, MeldShape, SUIT_ORDER, candidatesWith, interpretations, pickDiscard, takeOut } from '../rummy';

/*
 * Burraco — the common Italian rules (FIBUR-style), see apps/web/src/games/burraco/rules.ts:
 * - 108 cards (2 French decks + 4 jokers). 11 cards each; one pozzetto of 11 cards per side
 *   (2 with 2 or 4 players, 3 with 3 players), one card face up starts the discard pile, the rest is the stock.
 * - 4 players: partners sitting opposite share melds and pozzetto. 2 or 3 players: everyone for themselves.
 * - Turn: draw the top of the stock or take the WHOLE discard pile; meld sequences (3+ consecutive
 *   cards of one suit, ace low or high, up to ace-to-ace) or sets (3+ cards of one rank, suits may
 *   repeat, no sets of twos); attach to your side's melds; discard one card.
 * - Wilds: jokers and every 2 (pinelle). At most one wild per meld; a 2 in its natural place in a
 *   sequence of its suit is a natural card. A wild in a sequence moves to an end when the natural card
 *   it stands for is attached (melds are re-read freely as long as kind, suit/rank and validity hold).
 * - Taking a single-card pile: that card may not be discarded in the same turn.
 * - Emptying your hand while your side has not taken its pozzetto: by melding, take it at once and
 *   keep playing ("al volo"); by discarding, take it and play it from your next turn.
 * - Closing: after the side's pozzetto is taken and with at least one burraco on its table, discard
 *   your last card. Melds must always leave a card to discard (two while the side cannot close).
 * - Stock down to 2 cards at the end of a turn: the hand ends with no closing bonus. House safety rule:
 *   the same happens after 400 turns in one hand (players trading the discard pile forever).
 * - Scoring: card values on the table plus (joker 30, 2 20, ace 15, 8-K 10, 3-7 5), cards in hand
 *   minus; burraco (7+ cards) pulito 200 / sporco 100; closing +100; pozzetto not taken -100.
 *   Match to a target (option, default 2005 for pairs, 1005 otherwise), higher score wins.
 */

const HAND_END_DELAY = 6000;
export const HAND = 11;
export const CLOSE_BONUS = 100;
export const NO_POZZETTO = 100;
export const PULITO = 200;
export const SPORCO = 100;
/** The hand ends when a turn finishes with this many cards (or fewer) left in the stock. */
export const STOCK_END = 2;
/** Safety valve: a hand where nobody draws from the stock any more still ends. */
export const MAX_TURNS = 400;

export const isTwo = (c: string) => !isJoker(c) && frRank(c) === 2;
export const isWild = (c: string) => isJoker(c) || isTwo(c);

export const rulesBur: MeldRules = {
  wild: isWild,
  canBeNatural: isTwo,
  maxWild: 1,
  fullRun: true,
  swappable: () => false,
};

export function cardValue(c: string): number {
  if (isJoker(c)) return 30;
  const r = frRank(c);
  if (r === 2) return 20;
  if (r === 1) return 15;
  return r >= 8 ? 10 : 5;
}

/* ------------------------------------------------------------------ melds */

/** Every valid reading of `cards` as one Burraco meld. */
export function interpret(cards: string[]): MeldShape[] {
  if (!Array.isArray(cards) || cards.length < 3 || cards.some((c) => typeof c !== 'string')) return [];
  if (new Set(cards).size !== cards.length) return [];
  const out = interpretations(cards, rulesBur).filter((m) => m.kind === 'run');
  // sets: one rank (not 2), suits may repeat, any length, at most one wild
  const wild = cards.filter(isWild), nat = cards.filter((c) => !isWild(c));
  if (wild.length <= 1 && nat.length >= 2) {
    const r = frRank(nat[0]);
    if (nat.every((c) => frRank(c) === r)) {
      const sorted = nat.slice().sort((a, b) => SUIT_ORDER.indexOf(frSuit(a) as never) - SUIT_ORDER.indexOf(frSuit(b) as never) || (a < b ? -1 : 1));
      out.push({ kind: 'set', cards: [...sorted, ...wild], rank: r, suit: null, wilds: wild.map((_, i) => sorted.length + i) });
    }
  }
  return out;
}

/** Preferred reading: fewest wilds; in a sequence the wild sits as high as possible. */
function pick(ms: MeldShape[]): MeldShape | null {
  let best: MeldShape | null = null;
  for (const m of ms) {
    if (!best || m.wilds.length < best.wilds.length || (m.wilds.length === best.wilds.length && m.rank > best.rank && m.kind === 'run')) best = m;
  }
  return best;
}

export const meldOf = (cards: string[]): MeldShape | null => pick(interpret(cards));

/** The meld after attaching `add` (re-read freely: a wild may move to an end of the sequence). */
export function attachBur(m: MeldShape, add: string[]): MeldShape | null {
  if (!Array.isArray(add) || !add.length) return null;
  return pick(interpret([...m.cards, ...add]).filter((x) => x.kind === m.kind && (m.kind === 'set' ? x.rank === m.rank : x.suit === m.suit)));
}

export const isBurraco = (m: MeldShape) => m.cards.length >= 7;
export const isPulito = (m: MeldShape) => isBurraco(m) && m.wilds.length === 0;
export const burracoBonus = (m: MeldShape) => (!isBurraco(m) ? 0 : m.wilds.length ? SPORCO : PULITO);
export const meldPoints = (m: MeldShape) => m.cards.reduce((a, c) => a + cardValue(c), 0);

/* ------------------------------------------------------------------ state */

export interface BurOptions { target?: number }

export interface BurTeamSummary {
  melded: number;
  burraco: number;
  pulito: number;
  sporco: number;
  close: number;
  /** 0, or -100 when the pozzetto was never taken. */
  pozzetto: number;
  inHand: number;
  total: number;
}

export interface BurSummary {
  closer: Seat | null;
  teams: BurTeamSummary[];
  /** Remaining hands, revealed during the end-of-hand pause only. */
  hands: string[][] | null;
}

/** Last public action, for the status line and sounds. */
export interface BurAct {
  seat: Seat;
  t: 'draw' | 'pick' | 'meld' | 'attach' | 'discard';
  cards?: string[];
  /** pick: how many cards were taken. */
  n?: number;
  /** The hand emptied and the pozzetto was taken with this action. */
  poz?: boolean;
}

export interface BurState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  stock: string[];
  discard: string[];
  /** Pozzetti still on the table. */
  pozzetti: string[][];
  /** Per side: has it taken its pozzetto, and who took it. */
  pozTaken: boolean[];
  pozBy: (Seat | null)[];
  hands: string[][];
  melds: Meld[];
  nextId: number;
  totals: number[];
  target: number;
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  phase: 'play' | 'handEnd' | 'over';
  handNo: number;
  /** Turns completed in this hand. */
  turns: number;
  /** The single card taken from the pile this turn: it may not be discarded. */
  noDiscard: string | null;
  last: BurSummary | null;
  lastAct: BurAct | null;
  winnerTeam: number | null;
}

export interface BurView {
  n: number;
  me: Seat;
  names: string[];
  teams: Seat[][];
  hand: string[];
  handCounts: number[];
  stockCount: number;
  discard: string[];
  pozzettiLeft: number;
  pozTaken: boolean[];
  pozBy: (Seat | null)[];
  melds: Meld[];
  hasBurraco: boolean[];
  canClose: boolean[];
  totals: number[];
  target: number;
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  phase: BurState['phase'];
  handNo: number;
  noDiscard: string | null;
  last: BurSummary | null;
  lastAct: BurAct | null;
}

export type BurAction =
  | { t: 'draw' }
  | { t: 'pick' }
  | { t: 'meld'; cards: string[] }
  | { t: 'attach'; meld: number; cards: string[] }
  | { t: 'discard'; card: string };

export const teamsOf = (n: number): Seat[][] => (n === 4 ? [[0, 2], [1, 3]] : Array.from({ length: n }, (_, i) => [i]));
export const teamOf = (n: number, seat: Seat) => (n === 4 ? seat % 2 : seat);
export const defaultTarget = (n: number) => (n === 4 ? 2005 : 1005);

export const sideHasBurraco = (melds: Meld[], n: number, side: number) => melds.some((m) => teamOf(n, m.owner) === side && isBurraco(m));
export const sideCanClose = (s: { melds: Meld[]; n: number; pozTaken: boolean[] }, side: number) => s.pozTaken[side] && sideHasBurraco(s.melds, s.n, side);

/** Cards that must stay in hand after melding: 0 before the pozzetto (it is taken at once), else 1 or 2. */
export const leaveFor = (s: { melds: Meld[]; n: number; pozTaken: boolean[] }, side: number) => (!s.pozTaken[side] ? 0 : sideHasBurraco(s.melds, s.n, side) ? 1 : 2);

function deal(s: BurState): BurState {
  const [deck, rng] = shuffle(frenchDeck(2, 2), s.rng);
  s.rng = rng;
  s.hands = s.hands.map(() => []);
  for (let r = 0; r < HAND; r++) for (let p = 0; p < s.n; p++) s.hands[p].push(deck.pop()!);
  const sides = teamsOf(s.n).length;
  s.pozzetti = Array.from({ length: sides }, () => deck.splice(deck.length - HAND, HAND));
  s.pozTaken = Array(sides).fill(false);
  s.pozBy = Array(sides).fill(null);
  s.discard = [deck.pop()!];
  s.stock = deck;
  s.melds = [];
  s.turn = (s.dealer + 1) % s.n;
  s.step = 'draw';
  s.phase = 'play';
  s.handNo += 1;
  s.turns = 0;
  s.noDiscard = null;
  s.lastAct = null;
  return s;
}

function takePozzetto(t: BurState, seat: Seat) {
  const side = teamOf(t.n, seat);
  t.pozTaken[side] = true;
  t.pozBy[side] = seat;
  t.hands[seat] = t.pozzetti.pop() ?? [];
  t.noDiscard = null;
}

function endHand(t: BurState, closer: Seat | null) {
  const teams = teamsOf(t.n);
  const sums: BurTeamSummary[] = teams.map((tm, ti) => {
    const mine = t.melds.filter((m) => teamOf(t.n, m.owner) === ti);
    const melded = mine.reduce((a, m) => a + meldPoints(m), 0);
    const pulito = mine.filter(isPulito).length;
    const sporco = mine.filter((m) => isBurraco(m) && !isPulito(m)).length;
    const burraco = pulito * PULITO + sporco * SPORCO;
    const inHand = tm.reduce((a, s) => a + t.hands[s].reduce((b, c) => b + cardValue(c), 0), 0);
    const close = closer !== null && teamOf(t.n, closer) === ti ? CLOSE_BONUS : 0;
    const pozzetto = t.pozTaken[ti] ? 0 : -NO_POZZETTO;
    return { melded, burraco, pulito, sporco, close, pozzetto, inHand, total: melded + burraco + close + pozzetto - inHand };
  });
  sums.forEach((x, ti) => (t.totals[ti] += x.total));
  t.last = { closer, teams: sums, hands: t.hands.map((h) => h.slice()) };
  t.phase = 'handEnd';
}

export const burraco: GameEngine<BurState, BurAction, BurView, BurOptions> = {
  id: 'burraco',
  counts: [2, 3, 4],
  coop: false,
  teams: (n) => (n === 4 ? [[0, 2], [1, 3]] : null),
  defaultOptions: (n) => ({ target: defaultTarget(n) }),

  setup({ players, seed, options }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const tg = Number(options?.target);
    const s: BurState = {
      n, players, rng: seed >>> 0, stock: [], discard: [], pozzetti: [], pozTaken: [], pozBy: [],
      hands: Array.from({ length: n }, () => []), melds: [], nextId: 1, totals: teamsOf(n).map(() => 0),
      target: Number.isFinite(tg) && tg > 0 ? Math.floor(tg) : defaultTarget(n),
      dealer: n - 1, turn: 0, step: 'draw', phase: 'play', handNo: 0, turns: 0, noDiscard: null, last: null, lastAct: null, winnerTeam: null,
    };
    return deal(s);
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const t = structuredClone(s);
    const side = teamOf(t.n, seat);

    /** Shared checks after a meld or attach; takes the pozzetto when the hand is empty. */
    const after = (act: BurAct): BurState => {
      const h = t.hands[seat];
      if (h.length === 0) {
        if (t.pozTaken[side]) throw new IllegalAction('keep a card to discard');
        takePozzetto(t, seat);
        act.poz = true;
      } else if (h.length === 1) {
        if (t.pozTaken[side] && !sideHasBurraco(t.melds, t.n, side)) throw new IllegalAction('keep two cards until your side can close');
        if (h[0] === t.noDiscard) throw new IllegalAction('keep a card you may discard');
      }
      t.lastAct = act;
      return t;
    };

    switch (a.t) {
      case 'draw': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        if (!t.stock.length) throw new IllegalAction('stock empty');
        t.hands[seat].push(t.stock.pop()!);
        t.step = 'play';
        t.noDiscard = null;
        t.lastAct = { seat, t: 'draw' };
        return t;
      }
      case 'pick': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        if (!t.discard.length) throw new IllegalAction('discard pile empty');
        const pile = t.discard;
        t.hands[seat].push(...pile);
        t.noDiscard = pile.length === 1 ? pile[0] : null;
        t.discard = [];
        t.step = 'play';
        t.lastAct = { seat, t: 'pick', n: pile.length, cards: pile.slice(-1) };
        return t;
      }
      case 'meld': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        const rest = takeOut(t.hands[seat], a.cards);
        const m = meldOf(a.cards);
        if (!m) throw new IllegalAction('invalid meld');
        t.melds.push({ ...m, id: t.nextId++, owner: seat });
        t.hands[seat] = rest;
        return after({ seat, t: 'meld', cards: a.cards.slice() });
      }
      case 'attach': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        const i = t.melds.findIndex((m) => m.id === a.meld);
        if (i < 0) throw new IllegalAction('no such meld');
        if (teamOf(t.n, t.melds[i].owner) !== side) throw new IllegalAction('not your side');
        const rest = takeOut(t.hands[seat], a.cards);
        const nm = attachBur(t.melds[i], a.cards);
        if (!nm) throw new IllegalAction('cards do not fit');
        t.melds[i] = { ...t.melds[i], ...nm };
        t.hands[seat] = rest;
        return after({ seat, t: 'attach', cards: a.cards.slice() });
      }
      case 'discard': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        if (typeof a.card !== 'string') throw new IllegalAction('bad card');
        const rest = takeOut(t.hands[seat], [a.card]);
        if (a.card === t.noDiscard && rest.length > 0) throw new IllegalAction('cannot discard the card just taken');
        const act: BurAct = { seat, t: 'discard', cards: [a.card] };
        t.discard.push(a.card);
        t.hands[seat] = rest;
        if (rest.length === 0) {
          if (!t.pozTaken[side]) {
            takePozzetto(t, seat);
            act.poz = true;
          } else if (sideCanClose(t, side)) {
            t.lastAct = act;
            endHand(t, seat);
            return t;
          } else {
            throw new IllegalAction('need the pozzetto and a burraco to close');
          }
        }
        t.lastAct = act;
        t.turns += 1;
        if (t.stock.length <= STOCK_END || t.turns >= MAX_TURNS) { endHand(t, null); return t; }
        t.turn = (seat + 1) % t.n;
        t.step = 'draw';
        t.noDiscard = null;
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
    const best = Math.max(...t.totals);
    const tops = t.totals.filter((x) => x === best).length;
    if (best >= t.target && tops === 1) t.winnerTeam = t.totals.indexOf(best);
    if (t.winnerTeam !== null) { t.phase = 'over'; return t; }
    t.dealer = (t.dealer + 1) % t.n;
    return deal(t);
  },

  view(s, seat) {
    const sides = teamsOf(s.n);
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      teams: sides,
      hand: seat >= 0 && seat < s.n ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      stockCount: s.stock.length,
      discard: s.discard.slice(),
      pozzettiLeft: s.pozzetti.length,
      pozTaken: s.pozTaken.slice(),
      pozBy: s.pozBy.slice(),
      melds: structuredClone(s.melds),
      hasBurraco: sides.map((_, ti) => sideHasBurraco(s.melds, s.n, ti)),
      canClose: sides.map((_, ti) => sideCanClose(s, ti)),
      totals: s.totals.slice(),
      target: s.target,
      dealer: s.dealer,
      turn: s.turn,
      step: s.step,
      phase: s.phase,
      handNo: s.handNo,
      noDiscard: s.noDiscard,
      last: s.last ? structuredClone(s.last) : null,
      lastAct: s.lastAct ? structuredClone(s.lastAct) : null,
    };
  },

  result(s) {
    if (s.phase !== 'over' || s.winnerTeam === null) return null;
    const teams = teamsOf(s.n);
    return { winners: teams[s.winnerTeam], scores: Array.from({ length: s.n }, (_, i) => s.totals[teamOf(s.n, i)]) };
  },

  bot(v, seat) {
    return botMove(v, seat);
  },
};

/* ------------------------------------------------------------------ bot search */

/** Search objective: table points, a push toward long melds (burraco), wilds kept for later. */
export function botValue(m: MeldShape): number {
  const L = m.cards.length;
  return meldPoints(m) + burracoBonus(m) + Math.min(L, 6) * 6 + (m.kind === 'run' ? 4 : 0) - m.wilds.length * 22;
}

const sortKey = (c: string) => (isJoker(c) ? 1000 : isTwo(c) ? 500 + SUIT_ORDER.indexOf(frSuit(c) as never) : SUIT_ORDER.indexOf(frSuit(c) as never) * 20 + frRank(c));

/** Candidate melds containing `first` (a non-wild card) drawn from `pool`. */
function candidates(first: string, pool: string[]): string[][] {
  const out = candidatesWith(first, pool, rulesBur);
  if (isWild(first)) return out;
  // sets with repeated suits and of any length
  const r = frRank(first);
  const same = pool.filter((c) => c !== first && !isWild(c) && frRank(c) === r);
  const seen = new Set<string>();
  const wilds = pool.filter((c) => isWild(c) && !seen.has(face(c)) && seen.add(face(c)));
  for (let k = 1; k <= same.length; k++) {
    const pickd = same.slice(0, k);
    if (k >= 2) out.push([first, ...pickd]);
    for (const w of wilds) out.push([first, ...pickd, w]);
  }
  return out;
}

export interface BurSearch { melds: MeldShape[]; value: number }

/** Best set of disjoint melds in `cards` for the bot's objective. */
export function findBurMelds(cards: string[], budget = 2500): BurSearch {
  const memo = new Map<string, BurSearch>();
  const rec = (rem: string[]): BurSearch => {
    if (rem.length < 3) return { melds: [], value: 0 };
    const key = rem.map(face).join(',');
    const hit = memo.get(key);
    if (hit) return hit;
    const first = rem[0];
    if (isWild(first)) return { melds: [], value: 0 }; // only wilds left (sorted last)
    let best = budget-- > 0 ? rec(rem.slice(1)) : { melds: [], value: 0 };
    if (budget > 0) {
      const seen = new Set<string>();
      const cands: { m: MeldShape; v: number }[] = [];
      for (const cs of candidates(first, rem)) {
        const m = meldOf(cs);
        if (!m) continue;
        const k = m.cards.map(face).sort().join(',');
        if (seen.has(k)) continue;
        seen.add(k);
        cands.push({ m, v: botValue(m) });
      }
      cands.sort((a, b) => b.v - a.v);
      for (const { m, v } of cands) {
        if (budget-- <= 0) break;
        const rest = rec(rem.filter((c) => !m.cards.includes(c)));
        if (v + rest.value > best.value) best = { melds: [m, ...rest.melds], value: v + rest.value };
      }
    }
    memo.set(key, best);
    return best;
  };
  const sorted = cards.slice().sort((a, b) => sortKey(a) - sortKey(b) || (a < b ? -1 : 1));
  const res = rec(sorted);
  // memoised results may name other physical copies of the same faces: map them back
  const left = cards.slice();
  const melds = res.melds.map((m) => {
    const cs = m.cards.map((c) => {
      let i = left.indexOf(c);
      if (i < 0) i = left.findIndex((x) => face(x) === face(c));
      return left.splice(i, 1)[0];
    });
    return { ...m, cards: cs };
  });
  return { melds, value: res.value };
}

/** Value of the melds that could actually be laid from `cards` while keeping `leave` cards. */
function layable(cards: string[], leave: number): number {
  const ms = findBurMelds(cards, 1500).melds.sort((a, b) => botValue(b) - botValue(a));
  let left = cards.length, value = 0;
  for (const m of ms) {
    if (left - m.cards.length < leave) continue;
    left -= m.cards.length;
    value += botValue(m);
  }
  return value;
}

/* ------------------------------------------------------------------ bot */

export function botMove(v: BurView, seat: Seat): BurAction {
  const hand = v.hand;
  const side = teamOf(v.n, seat);
  const mine = v.melds.filter((m) => teamOf(v.n, m.owner) === side);
  const theirs = v.melds.filter((m) => teamOf(v.n, m.owner) !== side);
  const pozTaken = v.pozTaken[side];
  const hasBur = v.hasBurraco[side];

  if (v.step === 'draw') {
    if (v.discard.length && v.stockCount > 0) {
      const pile = v.discard;
      const leave = leaveFor(v, side);
      const base = layable(hand, leave);
      const withPile = layable([...hand, ...pile], leave);
      let attach = 0;
      for (const c of pile) if (!isWild(c) && mine.some((m) => attachBur(m, [c]))) attach += 10 + cardValue(c);
      const wilds = pile.filter(isWild).length * 25;
      // a big pile is worth more early on (burraco material), less when the side is about to close
      const perCard = v.stockCount > 25 ? 3 : v.stockCount > 12 ? 1 : -3;
      const closing = pozTaken && hasBur ? -6 * pile.length : 0;
      const gain = withPile - base + attach + wilds + (pile.length - 1) * perCard + closing;
      if (gain >= 18) return { t: 'pick' };
    }
    return { t: 'draw' };
  }

  // play step: what may stay in hand after a meld/attach
  const legalRest = (rest: string[], burNow: boolean) => {
    if (rest.length === 0) return !pozTaken;
    if (rest.length === 1) return (!pozTaken || burNow) && rest[0] !== v.noDiscard;
    return true;
  };
  const without = (cs: string[]) => hand.filter((c) => !cs.includes(c));

  // 1. attach natural cards to our melds (cheapest first is irrelevant: every attached card scores)
  for (const c of hand) {
    if (isWild(c) && !isTwo(c)) continue;
    for (const m of mine) {
      const nm = attachBur(m, [c]);
      if (!nm || nm.wilds.length > m.wilds.length) continue; // a 2 used as a wild is handled below
      if (!legalRest(without([c]), hasBur || isBurraco(nm))) continue;
      return { t: 'attach', meld: m.id, cards: [c] };
    }
  }

  // 2. new melds
  const res = findBurMelds(hand);
  const ranked = res.melds.slice().sort((a, b) => botValue(b) - botValue(a));
  for (const m of ranked) {
    // a lone wild meld early on is not worth it unless it helps empty the hand
    if (m.wilds.length && m.cards.length === 3 && hand.length > 6 && v.stockCount > 15) continue;
    if (legalRest(without(m.cards), hasBur || isBurraco(m))) return { t: 'meld', cards: m.cards };
  }

  // 3. wild cards: complete a burraco (6 -> 7), or to empty the hand
  const wilds = hand.filter(isWild).sort((a, b) => cardValue(a) - cardValue(b));
  if (wilds.length) {
    const w = wilds[0];
    const opts = mine
      .filter((m) => m.wilds.length === 0 && !isPulito(m))
      .map((m) => ({ m, nm: attachBur(m, [w]) }))
      .filter((x): x is { m: Meld; nm: MeldShape } => !!x.nm)
      .sort((a, b) => b.m.cards.length - a.m.cards.length);
    const rest = without([w]);
    for (const { m, nm } of opts) {
      const useful = isBurraco(nm) || hand.length <= 3 || (rest.length === 0 && !pozTaken);
      if (useful && legalRest(rest, hasBur || isBurraco(nm))) return { t: 'attach', meld: m.id, cards: [w] };
    }
  }

  // 4. discard
  const legalDiscards = hand.filter((c) => c !== v.noDiscard || hand.length === 1);
  if (hand.length === 1) return { t: 'discard', card: hand[0] };
  const card = pickDiscard(hand, {
    R: rulesBur,
    cardValue,
    avoid: v.noDiscard,
    tableFits: (c) => mine.some((m) => !!attachBur(m, [c])),
    feeds: (c) => theirs.some((m) => !!attachBur(m, [c])),
  });
  return { t: 'discard', card: legalDiscards.includes(card) ? card : legalDiscards[0] };
}
