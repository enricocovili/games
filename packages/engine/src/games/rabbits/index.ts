import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { nextRand } from '../../core/rng';

/**
 * Rabbits: push-your-luck dice game. 8 dice with faces 1–5 and a rabbit (face 6, worth 5 points).
 * Tiles 21–36 hold 1–4 rabbits; the player with the most rabbits at the end wins.
 */

export const DICE = 8;
export const RABBIT = 6;
export const TILES = Array.from({ length: 16 }, (_, i) => 21 + i);
export const tileRabbits = (t: number) => (t <= 24 ? 1 : t <= 28 ? 2 : t <= 32 ? 3 : 4);
export const faceValue = (f: number) => (f === RABBIT ? 5 : f);

export interface Kept { face: number; count: number }

export type Claim = { from: 'grill'; tile: number } | { from: 'steal'; seat: Seat; tile: number };

export type TurnEnd =
  | { kind: 'claim'; seat: Seat; tile: number; from: Seat | null; sum: number }
  | { kind: 'bust'; seat: Seat; returned: number | null; flipped: number | null; why: 'noFace' | 'noClaim' };

export interface RabbitsState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  /** Face-up tiles still available, ascending. */
  grill: number[];
  /** Tiles turned face down (out of the game). */
  dead: number[];
  /** Each player's stack, top = last. */
  stacks: number[][];
  turn: Seat;
  /** Dice set aside this turn, in the order they were kept. */
  kept: Kept[];
  /** Faces on the table after the last roll, waiting for a choice; null = must roll or claim. */
  rolled: number[] | null;
  phase: 'play' | 'end' | 'over';
  last: TurnEnd | null;
  /** Number of rolls in the current turn (for UI animation keys). */
  rolls: number;
}

export interface RabbitsView extends Omit<RabbitsState, 'rng' | 'players'> {
  me: Seat;
  names: string[];
  /** Derived helpers for the current turn. */
  sum: number;
  diceLeft: number;
  canRoll: boolean;
  claims: Claim[];
  /** Faces of the current roll that may be kept. */
  keepable: number[];
  scores: number[];
}

export type RabbitsAction = { type: 'roll' } | { type: 'keep'; face: number } | { type: 'claim'; claim: Claim };

/* ------------------------------------------------------------------ rules helpers */

export const keptSum = (kept: Kept[]) => kept.reduce((a, k) => a + faceValue(k.face) * k.count, 0);
export const keptDice = (kept: Kept[]) => kept.reduce((a, k) => a + k.count, 0);
export const hasRabbit = (kept: Kept[]) => kept.some((k) => k.face === RABBIT);

/** What the current player could take with `sum`: the best grill tile (exact or next lower), and exact steals. */
export function claimsFor(grill: number[], stacks: number[][], me: Seat, sum: number, rabbit: boolean): Claim[] {
  if (!rabbit) return [];
  const out: Claim[] = [];
  const g = grill.filter((t) => t <= sum);
  if (g.length) out.push({ from: 'grill', tile: Math.max(...g) });
  stacks.forEach((st, seat) => {
    if (seat !== me && st.length && st[st.length - 1] === sum) out.push({ from: 'steal', seat, tile: sum });
  });
  return out;
}

export const scoreOf = (stack: number[]) => stack.reduce((a, t) => a + tileRabbits(t), 0);

function rollDice(n: number, rng: number): [number[], number] {
  const out: number[] = [];
  let s = rng;
  for (let i = 0; i < n; i++) {
    const [v, ns] = nextRand(s);
    s = ns;
    out.push(1 + Math.floor(v * 6));
  }
  return [out.sort((a, b) => a - b), s];
}

function currentClaims(s: RabbitsState) {
  return claimsFor(s.grill, s.stacks, s.turn, keptSum(s.kept), hasRabbit(s.kept));
}

function bust(t: RabbitsState, why: 'noFace' | 'noClaim') {
  const st = t.stacks[t.turn];
  const returned = st.length ? st.pop()! : null;
  if (returned !== null) t.grill = [...t.grill, returned].sort((a, b) => a - b);
  let flipped: number | null = null;
  const top = t.grill.length ? t.grill[t.grill.length - 1] : null;
  if (top !== null && top !== returned) {
    flipped = top;
    t.grill = t.grill.slice(0, -1);
    t.dead = [...t.dead, top].sort((a, b) => a - b);
  }
  t.last = { kind: 'bust', seat: t.turn, returned, flipped, why };
  t.phase = 'end';
}

/* ------------------------------------------------------------------ engine */

export const rabbits: GameEngine<RabbitsState, RabbitsAction, RabbitsView, {}> = {
  id: 'rabbits',
  counts: [2, 3, 4, 5, 6, 7],
  coop: false,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    return {
      n, players, rng: seed >>> 0, grill: TILES.slice(), dead: [], stacks: Array.from({ length: n }, () => []),
      turn: 0, kept: [], rolled: null, phase: 'play', last: null, rolls: 0,
    };
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const t = structuredClone(s);
    const left = DICE - keptDice(t.kept);

    if (a.type === 'roll') {
      if (t.rolled) throw new IllegalAction('choose a face first');
      if (left === 0) throw new IllegalAction('no dice left');
      const [dice, rng] = rollDice(left, t.rng);
      t.rng = rng;
      t.rolled = dice;
      t.rolls++;
      const used = new Set(t.kept.map((k) => k.face));
      if (dice.every((f) => used.has(f))) bust(t, 'noFace');
      return t;
    }

    if (a.type === 'keep') {
      if (!t.rolled) throw new IllegalAction('roll first');
      if (!Number.isInteger(a.face) || !t.rolled.includes(a.face)) throw new IllegalAction('face not rolled');
      if (t.kept.some((k) => k.face === a.face)) throw new IllegalAction('face already kept');
      t.kept.push({ face: a.face, count: t.rolled.filter((f) => f === a.face).length });
      t.rolled = null;
      if (keptDice(t.kept) === DICE && currentClaims(t).length === 0) bust(t, 'noClaim');
      return t;
    }

    if (a.type === 'claim') {
      if (t.rolled) throw new IllegalAction('choose a face first');
      const c = a.claim;
      const ok = currentClaims(t).find((x) => x.from === c?.from && x.tile === c.tile && (x.from === 'grill' || (c.from === 'steal' && x.seat === c.seat)));
      if (!ok) throw new IllegalAction('cannot take that tile');
      if (ok.from === 'grill') t.grill = t.grill.filter((x) => x !== ok.tile);
      else t.stacks[ok.seat].pop();
      t.stacks[seat].push(ok.tile);
      t.last = { kind: 'claim', seat, tile: ok.tile, from: ok.from === 'steal' ? ok.seat : null, sum: keptSum(t.kept) };
      t.phase = 'end';
      return t;
    }
    throw new IllegalAction('bad action');
  },

  pending: (s) => (s.phase === 'end' ? { delay: s.last?.kind === 'bust' ? 2200 : 1600 } : null),

  step(s) {
    if (s.phase !== 'end') return s;
    const t = structuredClone(s);
    t.kept = [];
    t.rolled = null;
    t.rolls = 0;
    if (t.grill.length === 0) { t.phase = 'over'; return t; }
    t.turn = (t.turn + 1) % t.n;
    t.phase = 'play';
    return t;
  },

  view(s, seat) {
    const { rng: _rng, players, ...pub } = s;
    const sum = keptSum(s.kept);
    const diceLeft = DICE - keptDice(s.kept);
    const used = new Set(s.kept.map((k) => k.face));
    return {
      ...structuredClone(pub),
      me: seat,
      names: players.map((p) => p.name),
      sum,
      diceLeft,
      canRoll: s.phase === 'play' && !s.rolled && diceLeft > 0,
      claims: s.phase === 'play' && !s.rolled ? currentClaims(s) : [],
      keepable: s.rolled ? [...new Set(s.rolled)].filter((f) => !used.has(f)) : [],
      scores: s.stacks.map(scoreOf),
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const scores = s.stacks.map(scoreOf);
    const best = Math.max(...scores);
    let top = scores.map((_, i) => i).filter((i) => scores[i] === best);
    if (top.length > 1) {
      const high = (i: number) => Math.max(0, ...s.stacks[i]);
      const h = Math.max(...top.map(high));
      top = top.filter((i) => high(i) === h);
    }
    return { winners: top.length === s.n && s.n > 1 ? [] : top, scores };
  },

  bot(v) {
    return botMove(v);
  },
};

/* ------------------------------------------------------------------ bot
 * Expectimax over the rest of the turn. State = (faces used, dice left, sum); at most a few
 * thousand states, so it is solved exactly for the current board and cached for the turn.
 */

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
/** All roll outcomes of d dice as face counts [c1..c6] with probabilities. */
const OUTCOMES: { counts: number[]; p: number }[][] = [];
for (let d = 0; d <= DICE; d++) {
  const list: { counts: number[]; p: number }[] = [];
  const rec = (face: number, left: number, acc: number[]) => {
    if (face === 6) {
      const counts = [...acc, left];
      const ways = FACT[d] / counts.reduce((a, c) => a * FACT[c], 1);
      list.push({ counts, p: ways / 6 ** d });
      return;
    }
    for (let c = 0; c <= left; c++) rec(face + 1, left - c, [...acc, c]);
  };
  rec(1, d, []);
  OUTCOMES.push(list);
}

interface Board { grill: number[]; stacks: number[][]; me: Seat; n: number }

function solver(b: Board) {
  const myTop = b.stacks[b.me].length ? b.stacks[b.me][b.stacks[b.me].length - 1] : null;
  const stealW = b.n === 2 ? 1 : 1 / (b.n - 1) + 0.15;
  const grillTop = b.grill.length ? b.grill[b.grill.length - 1] : 0;
  // A bust costs my top tile, and flips the highest grill tile out of the game (slightly bad for everyone).
  const BUST = -(myTop ? tileRabbits(myTop) : 0) - (grillTop && grillTop !== myTop ? 0.05 * tileRabbits(grillTop) : 0);
  const claimValue = (c: Claim) => tileRabbits(c.tile) * (c.from === 'steal' ? 1 + stealW : 1) + c.tile * 0.002;
  const stopVal = new Map<number, { v: number; c: Claim | null }>();
  const stop = (sum: number, rabbit: boolean) => {
    const key = sum * 2 + (rabbit ? 1 : 0);
    let r = stopVal.get(key);
    if (!r) {
      const cs = claimsFor(b.grill, b.stacks, b.me, sum, rabbit);
      r = { v: -Infinity, c: null };
      for (const c of cs) { const v = claimValue(c); if (v > r.v) r = { v, c }; }
      stopVal.set(key, r);
    }
    return r;
  };
  const memo = new Map<number, number>();
  // value after keeping: best of stopping and rolling again (or bust if neither)
  const after = (used: number, left: number, sum: number): number => {
    const key = (used << 12) | (left << 8) | sum;
    const m = memo.get(key);
    if (m !== undefined) return m;
    const st = stop(sum, (used & (1 << RABBIT)) !== 0).v;
    let best = st;
    if (left > 0) best = Math.max(best, rollVal(used, left, sum));
    if (best === -Infinity) best = BUST;
    memo.set(key, best);
    return best;
  };
  const rollVal = (used: number, left: number, sum: number) => {
    let ev = 0;
    for (const o of OUTCOMES[left]) {
      let best = -Infinity;
      for (let f = 1; f <= 6; f++) {
        const c = o.counts[f - 1];
        if (!c || used & (1 << f)) continue;
        const v = after(used | (1 << f), left - c, sum + faceValue(f) * c);
        if (v > best) best = v;
      }
      ev += o.p * (best === -Infinity ? BUST : best);
    }
    return ev;
  };
  return { after, rollVal, stop };
}

let cache: { key: string; s: ReturnType<typeof solver> } | null = null;

function botMove(v: RabbitsView): RabbitsAction {
  const key = JSON.stringify([v.grill, v.stacks, v.me]);
  if (!cache || cache.key !== key) cache = { key, s: solver({ grill: v.grill, stacks: v.stacks, me: v.me, n: v.n }) };
  const sv = cache.s;
  const used = v.kept.reduce((a, k) => a | (1 << k.face), 0);
  if (v.rolled) {
    let best = -Infinity, face = v.keepable[0];
    for (const f of v.keepable) {
      const c = v.rolled.filter((x) => x === f).length;
      const val = sv.after(used | (1 << f), v.diceLeft - c, v.sum + faceValue(f) * c);
      if (val > best) { best = val; face = f; }
    }
    return { type: 'keep', face };
  }
  const st = sv.stop(v.sum, hasRabbit(v.kept));
  if (st.c && (!v.canRoll || st.v >= sv.rollVal(used, v.diceLeft, v.sum))) return { type: 'claim', claim: st.c };
  return { type: 'roll' };
}
