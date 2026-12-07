import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { shuffle } from '../../core/rng';

/**
 * Hopping Pigs: a betting race. Six pigs run from the start (0) over spaces 1–10 to the finish (11).
 * Each player secretly backs one or two pigs and plays cards that move any pig; spaces 1–10 hold one pig,
 * so a pig landing on an occupied space hops on to the next free one (backwards for mud).
 * The race ends as soon as a pig reaches the finish; the owner of the furthest owned pig wins.
 */

export const PIGS = ['pink', 'black', 'brown', 'white', 'spotted', 'ginger'] as const;
export type PigColour = (typeof PIGS)[number];
export const START = 0;
export const FINISH = 11;
export const HAND = 4;

export type Card =
  | { id: string; kind: 'pig'; pig: number; n: 1 | 2 }
  | { id: string; kind: 'jolly' }
  | { id: string; kind: 'mud' };

/** The 42-card deck: per pig three +1 and two +2 (30), six jolly +1 and six mud −1. */
export function makeDeck(): Card[] {
  const out: Card[] = [];
  let k = 0;
  const id = () => `c${String(k++).padStart(2, '0')}`;
  PIGS.forEach((_, pig) => {
    for (let i = 0; i < 3; i++) out.push({ id: id(), kind: 'pig', pig, n: 1 });
    for (let i = 0; i < 2; i++) out.push({ id: id(), kind: 'pig', pig, n: 2 });
  });
  for (let i = 0; i < 6; i++) out.push({ id: id(), kind: 'jolly' });
  for (let i = 0; i < 6; i++) out.push({ id: id(), kind: 'mud' });
  return out;
}

export const needsTarget = (c: Card) => c.kind !== 'pig';
export const cardDelta = (c: Card) => (c.kind === 'pig' ? c.n : c.kind === 'jolly' ? 1 : -1);
/** Pigs per player: two each with 2–3 players, one each with 4–6. */
export const pigsPerPlayer = (n: number) => (n <= 3 ? 2 : 1);

export interface Move {
  seat: Seat;
  card: Card;
  pig: number;
  from: number;
  to: number;
  /** Occupied spaces the pig hopped over (beyond the plain move). */
  hops: number;
}

export interface PigsState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  /** Position of each pig, 0 = start … 11 = finish. */
  pos: number[];
  /** Secret pigs per seat. */
  secret: number[][];
  hands: Card[][];
  deck: Card[];
  discard: Card[];
  turn: Seat;
  /** 'finish': a pig just crossed the line (short pause before the result). */
  phase: 'play' | 'finish' | 'over';
  last: Move | null;
  /** Cards played so far (animation key). */
  plays: number;
  /** Times the discard pile was shuffled back into the deck. */
  reshuffles: number;
}

export interface PigsView {
  n: number;
  me: Seat;
  names: string[];
  pos: number[];
  turn: Seat;
  phase: PigsState['phase'];
  last: Move | null;
  plays: number;
  reshuffles: number;
  /** My hand ([] for spectators). */
  hand: Card[];
  handCounts: number[];
  deckCount: number;
  discardCount: number;
  discardTop: Card | null;
  /** My secret pigs ([] for spectators). */
  mine: number[];
  pigsEach: number;
  /** Everyone's secret pigs once the race is over; before that only my own entry is filled. */
  secrets: (number[] | null)[];
  /** Pigs from first to last. */
  ranking: number[];
}

export type PigsAction = { type: 'play'; card: string; pig?: number };

/* ------------------------------------------------------------------ rules helpers */

const onTrack = (p: number) => p > START && p < FINISH;

/**
 * Where `pig` ends up after moving `delta` spaces. Spaces 1–10 hold one pig: forward it hops on to the
 * first free space beyond (or the finish), backward to the first free space behind (or the start).
 */
export function landing(pos: readonly number[], pig: number, delta: number): { to: number; hops: number } {
  const from = pos[pig];
  const taken = (p: number) => onTrack(p) && pos.some((q, i) => i !== pig && q === p);
  let to = from + delta, hops = 0;
  if (delta > 0) {
    if (to >= FINISH) return { to: FINISH, hops: 0 };
    while (taken(to)) { to++; hops++; }
    return { to: Math.min(to, FINISH), hops };
  }
  if (delta < 0) {
    if (to <= START) return { to: START, hops: 0 };
    while (taken(to)) { to--; hops++; }
    return { to: Math.max(to, START), hops };
  }
  return { to: from, hops: 0 };
}

/** Pigs ordered by position, furthest first (ties by pig number). */
export const rankPigs = (pos: readonly number[]) => pos.map((_, i) => i).sort((a, b) => pos[b] - pos[a] || a - b);

/** Each seat's best position: its furthest pig. */
export const bestOf = (pos: readonly number[], secret: number[][]) => secret.map((ps) => Math.max(...ps.map((p) => pos[p])));

export function winnersOf(pos: readonly number[], secret: number[][]): Seat[] {
  const best = bestOf(pos, secret);
  const top = Math.max(...best);
  return best.map((_, i) => i).filter((i) => best[i] === top);
}

/* ------------------------------------------------------------------ engine */

export const pigs: GameEngine<PigsState, PigsAction, PigsView, {}> = {
  id: 'pigs',
  counts: [2, 3, 4, 5, 6],
  coop: false,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    let rng = seed >>> 0;
    let order: number[], deck: Card[];
    [order, rng] = shuffle(PIGS.map((_, i) => i), rng);
    [deck, rng] = shuffle(makeDeck(), rng);
    const k = pigsPerPlayer(n);
    const secret = Array.from({ length: n }, (_, s) => order.slice(s * k, s * k + k).sort((a, b) => a - b));
    const hands = Array.from({ length: n }, () => deck.splice(0, HAND));
    return {
      n, players, rng, pos: PIGS.map(() => START), secret, hands, deck, discard: [],
      turn: 0, phase: 'play', last: null, plays: 0, reshuffles: 0,
    };
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object' || a.type !== 'play') throw new IllegalAction('bad action');
    const card = s.hands[seat].find((c) => c.id === a.card);
    if (!card) throw new IllegalAction('card not in hand');
    let pig: number;
    if (card.kind === 'pig') {
      if (a.pig !== undefined && a.pig !== card.pig) throw new IllegalAction('that card moves another pig');
      pig = card.pig;
    } else {
      if (!Number.isInteger(a.pig) || a.pig! < 0 || a.pig! >= PIGS.length) throw new IllegalAction('choose a pig');
      pig = a.pig!;
    }

    const t = structuredClone(s);
    const from = t.pos[pig];
    const { to, hops } = landing(t.pos, pig, cardDelta(card));
    t.pos[pig] = to;
    t.hands[seat] = t.hands[seat].filter((c) => c.id !== card.id);
    t.discard.push(card);
    t.last = { seat, card, pig, from, to, hops };
    t.plays++;

    if (to === FINISH) { t.phase = 'finish'; return t; }

    // draw one; an empty deck takes the shuffled discards (with 42 cards and at most 24 in hands, there always are some)
    if (!t.deck.length && t.discard.length) {
      [t.deck, t.rng] = shuffle(t.discard, t.rng);
      t.discard = [];
      t.reshuffles++;
    }
    if (t.deck.length) t.hands[seat].push(t.deck.shift()!);
    t.turn = (t.turn + 1) % t.n;
    return t;
  },

  pending: (s) => (s.phase === 'finish' ? { delay: 1500 } : null),

  step(s) {
    if (s.phase !== 'finish') return s;
    return { ...structuredClone(s), phase: 'over' };
  },

  view(s, seat) {
    const over = s.phase === 'over';
    const mine = seat >= 0 && seat < s.n ? s.secret[seat].slice() : [];
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      pos: s.pos.slice(),
      turn: s.turn,
      phase: s.phase,
      last: s.last ? structuredClone(s.last) : null,
      plays: s.plays,
      reshuffles: s.reshuffles,
      hand: seat >= 0 && seat < s.n ? structuredClone(s.hands[seat]) : [],
      handCounts: s.hands.map((h) => h.length),
      deckCount: s.deck.length,
      discardCount: s.discard.length,
      discardTop: s.discard.length ? structuredClone(s.discard[s.discard.length - 1]) : null,
      mine,
      pigsEach: pigsPerPlayer(s.n),
      secrets: s.secret.map((ps, i) => (over || i === seat ? ps.slice() : null)),
      ranking: rankPigs(s.pos),
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const best = bestOf(s.pos, s.secret);
    const finisher = s.pos.findIndex((p) => p === FINISH);
    return {
      winners: winnersOf(s.pos, s.secret),
      scores: best,
      detail: { finisher: finisher >= 0 ? PIGS[finisher] : '' },
    };
  },

  bot(v, _seat, rand) {
    return botMove(v, rand);
  },
};

/* ------------------------------------------------------------------ bot
 * One-ply heuristic from the bot's own view: simulate every card/target, score the board from its point of view
 * (its best pig far ahead, the leading other pig held back, flexible cards kept), sometimes bluff by pushing a
 * harmless other pig so its own colour is less obvious.
 */

interface Option { a: PigsAction; score: number; bluff: boolean }

export function botMove(v: PigsView, rand: () => number): PigsAction {
  const mine = new Set(v.mine);
  const others = v.pos.map((_, i) => i).filter((i) => !mine.has(i));
  // Probability that a pig I do not own belongs to an opponent.
  const ownedByOthers = (v.n - 1) * v.pigsEach;
  const pOwned = others.length ? ownedByOthers / others.length : 0;

  const evalBoard = (pos: number[]) => {
    const myBest = Math.max(...v.mine.map((p) => pos[p]));
    const mySum = v.mine.reduce((a, p) => a + pos[p], 0);
    const otherPos = others.map((p) => pos[p]).sort((a, b) => b - a);
    const lead = otherPos[0] ?? 0;
    const second = otherPos[1] ?? 0;
    // a rival close to the line is a real threat: anyone may finish it next turn
    const danger = (p: number) => (p >= 10 ? 30 : p >= 9 ? 10 : p >= 8 ? 3 : 0);
    const fear = 0.5 + 0.5 * pOwned; // even an unowned pig ends the race when it crosses
    return 12 * myBest + 3 * mySum - 7 * pOwned * lead - 2 * pOwned * second - fear * (danger(lead) + danger(second));
  };

  const opts: Option[] = [];
  for (const c of v.hand) {
    const targets = c.kind === 'pig' ? [c.pig] : v.pos.map((_, i) => i);
    for (const pig of targets) {
      const pos = v.pos.slice();
      const { to } = landing(pos, pig, cardDelta(c));
      pos[pig] = to;
      let score: number;
      if (to === FINISH) {
        if (mine.has(pig)) score = 1e6;
        else {
          // the race ends now: good only if the finisher is likely unowned and my pig is clearly ahead of the rest
          const myBest = Math.max(...v.mine.map((p) => pos[p]));
          const restBest = Math.max(0, ...others.filter((p) => p !== pig).map((p) => pos[p]));
          score = -1e5 * pOwned + (myBest > restBest ? 5e4 * (1 - pOwned) : -5e4 * (1 - pOwned));
        }
      } else score = evalBoard(pos);
      if (c.kind !== 'pig') score -= 3; // keep jolly/mud for when they matter
      if (c.kind === 'pig' && c.n === 2) score -= 0.5; // on a tie, keep the +2 for a bigger leap later
      if (pos[pig] === v.pos[pig]) score -= 4; // wasted card
      const bluff = !mine.has(pig) && to > v.pos[pig] && to < FINISH && pos[pig] <= Math.max(...v.mine.map((p) => pos[p])) && to < 9;
      opts.push({ a: c.kind === 'pig' ? { type: 'play', card: c.id } : { type: 'play', card: c.id, pig }, score: score + rand() * 0.5, bluff });
    }
  }
  opts.sort((x, y) => y.score - x.score);
  const best = opts[0];
  // Bluff now and then, when nothing urgent is on the table.
  if (best.score < 1e4 && rand() < 0.18) {
    const bluffs = opts.filter((o) => o.bluff && o.score > best.score - 25);
    if (bluffs.length) return bluffs[Math.floor(rand() * bluffs.length)].a;
  }
  return best.a;
}
