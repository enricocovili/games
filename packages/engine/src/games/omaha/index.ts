/**
 * Pot-limit Omaha: the Hold'em tournament (blinds, side pots, showdown, elimination) with four hole cards,
 * hands made from exactly two of them plus exactly three board cards, and raises capped at the pot.
 */
import { makePoker, pokerBot, cardInt, PokerVariant } from '../holdem';
import type { HoldemView, HoldemAction, HoldemState, LastAct } from '../holdem';

export type OmahaView = HoldemView;
export type OmahaAction = HoldemAction;
export type OmahaState = HoldemState;
export type { LastAct };

/* ------------------------------------------------------------------ evaluator */

/**
 * Score of exactly five card ints, same encoding as the Hold'em evaluator (category = score >> 20),
 * written without allocations because Omaha evaluates up to 60 five-card hands per player.
 */
export function eval5(a: number, b: number, c: number, d: number, e: number): number {
  let r0 = (a >> 2) + 2, r1 = (b >> 2) + 2, r2 = (c >> 2) + 2, r3 = (d >> 2) + 2, r4 = (e >> 2) + 2, t: number;
  // sort ranks descending (sorting network for five)
  if (r0 < r1) { t = r0; r0 = r1; r1 = t; }
  if (r3 < r4) { t = r3; r3 = r4; r4 = t; }
  if (r2 < r4) { t = r2; r2 = r4; r4 = t; }
  if (r2 < r3) { t = r2; r2 = r3; r3 = t; }
  if (r1 < r4) { t = r1; r1 = r4; r4 = t; }
  if (r0 < r3) { t = r0; r0 = r3; r3 = t; }
  if (r0 < r2) { t = r0; r0 = r2; r2 = t; }
  if (r1 < r3) { t = r1; r1 = r3; r3 = t; }
  if (r1 < r2) { t = r1; r1 = r2; r2 = t; }
  const e01 = r0 === r1, e12 = r1 === r2, e23 = r2 === r3, e34 = r3 === r4;
  if (!(e01 || e12 || e23 || e34)) {
    const flush = (a & 3) === (b & 3) && (a & 3) === (c & 3) && (a & 3) === (d & 3) && (a & 3) === (e & 3);
    const high = r0 - r4 === 4 ? r0 : r0 === 14 && r1 === 5 ? 5 : 0;
    if (high) return ((flush ? 8 : 4) << 20) | (high << 16);
    return ((flush ? 5 : 0) << 20) | (r0 << 16) | (r1 << 12) | (r2 << 8) | (r3 << 4) | r4;
  }
  if (e12 && e23) {
    if (e01) return (7 << 20) | (r0 << 16) | (r4 << 12);
    if (e34) return (7 << 20) | (r1 << 16) | (r0 << 12);
  }
  if (e01 && e12) return e34 ? (6 << 20) | (r0 << 16) | (r3 << 12) : (3 << 20) | (r0 << 16) | (r3 << 12) | (r4 << 8);
  if (e23 && e34) return e01 ? (6 << 20) | (r2 << 16) | (r0 << 12) : (3 << 20) | (r2 << 16) | (r0 << 12) | (r1 << 8);
  if (e12 && e23) return (3 << 20) | (r1 << 16) | (r0 << 12) | (r4 << 8);
  if (e01 && e23) return (2 << 20) | (r0 << 16) | (r2 << 12) | (r4 << 8);
  if (e01 && e34) return (2 << 20) | (r0 << 16) | (r3 << 12) | (r2 << 8);
  if (e12 && e34) return (2 << 20) | (r1 << 16) | (r3 << 12) | (r0 << 8);
  if (e01) return (1 << 20) | (r0 << 16) | (r2 << 12) | (r3 << 8) | (r4 << 4);
  if (e12) return (1 << 20) | (r1 << 16) | (r0 << 12) | (r3 << 8) | (r4 << 4);
  if (e23) return (1 << 20) | (r2 << 16) | (r0 << 12) | (r1 << 8) | (r4 << 4);
  return (1 << 20) | (r3 << 16) | (r0 << 12) | (r1 << 8) | (r2 << 4);
}

/**
 * Best Omaha score: exactly two of the hole ints (from index `h0`, `hn` of them) with exactly three board ints
 * (from index `b0`, `bn` of them, 3..5). Works on one flat buffer to stay allocation-free.
 */
export function omahaInts(cs: ArrayLike<number>, h0: number, hn: number, b0: number, bn: number): number {
  let best = -1;
  for (let i = h0; i < h0 + hn; i++) for (let j = i + 1; j < h0 + hn; j++) {
    const x = cs[i], y = cs[j];
    for (let p = b0; p < b0 + bn; p++) for (let q = p + 1; q < b0 + bn; q++) for (let r = q + 1; r < b0 + bn; r++) {
      const sc = eval5(x, y, cs[p], cs[q], cs[r]);
      if (sc > best) best = sc;
    }
  }
  return best;
}

/** Best score using exactly two hole cards and exactly three board cards (board of 3..5 cards). */
export function omahaScore(hole: string[], board: string[]): number {
  const cs = [...hole, ...board].map(cardInt);
  return omahaInts(cs, 0, hole.length, hole.length, board.length);
}

/** The two hole cards and three board cards forming the best Omaha hand. */
export function omahaBest(hole: string[], board: string[]): string[] {
  const H = hole.map(cardInt), B = board.map(cardInt);
  let best = -1, out: string[] = [];
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++)
    for (let p = 0; p < B.length; p++) for (let q = p + 1; q < B.length; q++) for (let r = q + 1; r < B.length; r++) {
      const sc = eval5(H[i], H[j], B[p], B[q], B[r]);
      if (sc > best) { best = sc; out = [hole[i], hole[j], board[p], board[q], board[r]]; }
    }
  return out;
}

/* ------------------------------------------------------------------ bot helpers */

const RV: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11, T: 10 };
const rankVal = (c: string) => RV[c[0]] ?? Number(c[0]);

/**
 * Pre-flop points for four hole cards (Hutchison-style): high pairs, suited aces/kings,
 * connected cards that make straights with two of them, minus "danglers" that work with nothing.
 * Roughly 0 (rag rainbow) .. 32 (AAKK double-suited).
 */
export function omahaPoints(hole: string[]): number {
  const rs = hole.map(rankVal);
  const cnt = new Map<number, number>();
  for (const r of rs) cnt.set(r, (cnt.get(r) ?? 0) + 1);
  let pts = 0;
  const pairPts = (r: number) => (r === 14 ? 8 : r === 13 ? 7 : r === 12 ? 6 : r === 11 ? 5 : r === 10 ? 4.5 : 1.2 + (r - 2) * 0.4);
  for (const [r, k] of cnt) {
    if (k === 2) pts += pairPts(r);
    else if (k === 3) pts += pairPts(r) - 3; // the third card is dead weight
    else if (k === 4) pts -= 4;
  }
  // suits: only two of a suit can be used; a third is wasted
  const suits = new Map<string, number[]>();
  hole.forEach((c, i) => suits.set(c[1], [...(suits.get(c[1]) ?? []), rs[i]]));
  const used = new Array(4).fill(false);
  for (const rsOfSuit of suits.values()) {
    if (rsOfSuit.length < 2) continue;
    const top = Math.max(...rsOfSuit);
    let p = top === 14 ? 4 : top === 13 ? 3 : top === 12 ? 2.5 : top >= 10 ? 2 : 1.5;
    if (rsOfSuit.length === 3) p -= 1;
    if (rsOfSuit.length === 4) p = 0.5;
    pts += p;
  }
  // connectedness between distinct ranks (ace also low)
  const distinct = [...cnt.keys()];
  for (let i = 0; i < distinct.length; i++) for (let j = i + 1; j < distinct.length; j++) {
    const a = distinct[i], b = distinct[j];
    let gap = Math.abs(a - b);
    if (a === 14 || b === 14) gap = Math.min(gap, Math.abs((a === 14 ? 1 : a) - (b === 14 ? 1 : b)));
    const p = gap === 1 ? 2.5 : gap === 2 ? 2 : gap === 3 ? 1.2 : gap === 4 ? 0.6 : 0;
    if (p > 0) {
      pts += p + (a >= 10 && b >= 10 ? 0.5 : 0);
      used[rs.indexOf(a)] = used[rs.indexOf(b)] = true;
    }
  }
  // high cards
  for (const r of rs) pts += r === 14 ? 1.5 : r === 13 ? 1 : r === 12 ? 0.7 : r === 11 ? 0.5 : 0;
  // danglers: not paired, not suited with another card, not connected
  hole.forEach((c, i) => {
    if (!used[i] && (cnt.get(rs[i]) ?? 0) < 2 && (suits.get(c[1])?.length ?? 0) < 2) pts -= 2;
  });
  return pts;
}

/** Omaha points mapped onto the Chen scale the shared bot is tuned for. */
export const omahaPre = (hole: string[]) => omahaPoints(hole) * 0.63;

/** Monte-Carlo win probability (ties shared) against `opps` random four-card hands. */
export function omahaEquity(hole: string[], board: string[], opps: number, samples: number, rand: () => number): number {
  const known = new Set([...hole, ...board].map(cardInt));
  const rest: number[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) rest.push(c);
  const hn = hole.length;
  const need = 5 - board.length;
  // buffer layout: [my hole (hn) | board (5) | opponent hole (4)]
  const buf = new Array(hn + 9).fill(0);
  hole.forEach((c, i) => (buf[i] = cardInt(c)));
  board.forEach((c, i) => (buf[hn + i] = cardInt(c)));
  const oppAt = hn + 5;
  const draw = Math.min(rest.length, need + 4 * opps);
  const fit = Math.floor((draw - need) / 4);
  let total = 0;
  for (let it = 0; it < samples; it++) {
    for (let k = 0; k < draw; k++) {
      const j = k + Math.floor(rand() * (rest.length - k));
      const tmp = rest[k]; rest[k] = rest[j]; rest[j] = tmp;
    }
    for (let k = 0; k < need; k++) buf[hn + board.length + k] = rest[k];
    const my = omahaInts(buf, 0, hn, hn, 5);
    let ties = 0, lost = false;
    for (let o = 0; o < fit; o++) {
      for (let k = 0; k < 4; k++) buf[oppAt + k] = rest[need + 4 * o + k];
      const sc = omahaInts(buf, oppAt, 4, hn, 5);
      if (sc > my) { lost = true; break; }
      if (sc === my) ties++;
    }
    if (!lost) total += 1 / (ties + 1);
  }
  return total / samples;
}

/* ------------------------------------------------------------------ engine */

export const OMAHA: PokerVariant = {
  id: 'omaha',
  holeCards: 4,
  limit: 'pl',
  score: omahaScore,
  best: omahaBest,
  // each Omaha evaluation is ~60 five-card hands: smaller Monte-Carlo budgets keep bots quick
  bot: pokerBot({ pre: omahaPre, equity: omahaEquity, samples: (n) => Math.max(60, Math.round(n * 0.6)) }),
};

export const omaha = makePoker(OMAHA);
