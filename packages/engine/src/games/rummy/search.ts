/**
 * Bot helpers shared by the rummy games: best partition of a hand into melds,
 * attach / swap opportunities, and a discard heuristic.
 */
import { face, frRank, frSuit, isJoker } from '../../core/cards';
import { MeldRules, MeldShape, attachTo, bestMeld, points40, swapWild } from './melds';

export interface SearchOpts {
  R: MeldRules;
  /** Value of a meld for the search objective. */
  value?: (m: MeldShape) => number;
  /** This card must end up in one of the melds. */
  must?: string;
  /** Max recursion nodes (keeps bots fast on huge hands). */
  budget?: number;
}

export interface SearchResult { melds: MeldShape[]; value: number }

/** All candidate melds containing `first` (a natural-capable card), drawn from `pool`. */
export function candidatesWith(first: string, pool: string[], R: MeldRules, forcedWild?: string): string[][] {
  const out: string[][] = [];
  const seen = new Set<string>();
  const push = (cards: string[]) => {
    if (forcedWild && !cards.includes(forcedWild)) return;
    const k = cards.map(face).sort().join(',');
    if (seen.has(k)) return;
    seen.add(k);
    out.push(cards);
  };
  const natOk = (c: string) => !isJoker(c) && (!R.wild(c) || R.canBeNatural(c));
  const wilds = forcedWild ? [forcedWild] : uniqueByFace(pool.filter((c) => c !== first && R.wild(c)));
  if (!natOk(first)) return out;
  const r = frRank(first), s = frSuit(first);

  // ---- sets: one card per other suit of the same rank
  const bySuit = new Map<string, string>();
  for (const c of pool) {
    if (c === first || !natOk(c) || frRank(c) !== r || frSuit(c) === s || bySuit.has(frSuit(c))) continue;
    if (forcedWild === c) continue;
    bySuit.set(frSuit(c), c);
  }
  const others = [...bySuit.values()];
  for (let mask = 1; mask < 1 << others.length; mask++) {
    const pick = others.filter((_, i) => mask & (1 << i));
    if (pick.length >= 2 && pick.length <= 3) push([first, ...pick]);
    if (pick.length >= 1 && pick.length <= 2 && R.maxWild > 0) for (const w of wilds) if (!pick.includes(w)) push([first, ...pick, w]);
  }

  // ---- runs of the suit, containing first's slot
  const slotsOf = (c: string) => (frRank(c) === 1 ? [1, 14] : [frRank(c)]);
  const sameSuit = pool.filter((c) => c !== first && natOk(c) && frSuit(c) === s && c !== forcedWild);
  const maxLen = R.fullRun ? 14 : 13;
  for (const p of slotsOf(first)) {
    for (let start = Math.max(1, p - maxLen + 1); start <= p; start++) {
      const used = new Set<string>([first]);
      const cards: string[] = [];
      let wildUsed: string | null = null;
      let ok = true;
      const fill = (q: number): boolean => {
        const want = q === 14 ? 1 : q;
        const n = sameSuit.find((c) => !used.has(c) && frRank(c) === want);
        if (n) { used.add(n); cards.push(n); return true; }
        if (R.maxWild < 1 || wildUsed) return false;
        const w = wilds.find((x) => !used.has(x));
        if (!w) return false;
        wildUsed = w; used.add(w); cards.push(w);
        return true;
      };
      for (let q = start; q < p; q++) if (!fill(q)) { ok = false; break; }
      if (!ok) continue;
      cards.push(first);
      for (let end = p; end <= 14 && end - start + 1 <= maxLen; end++) {
        if (end > p && !fill(end)) break;
        if (end - start + 1 >= 3) push(cards.slice());
      }
    }
  }
  return out;
}

function uniqueByFace(cs: string[]): string[] {
  const seen = new Set<string>();
  return cs.filter((c) => (seen.has(face(c)) ? false : (seen.add(face(c)), true)));
}

/** Best set of disjoint melds from `cards`. */
export function findMelds(cards: string[], o: SearchOpts): SearchResult {
  const R = o.R;
  const value = o.value ?? points40;
  let budget = o.budget ?? 4000;
  const memo = new Map<string, SearchResult>();
  const flexLast = (c: string) => (R.wild(c) ? 1 : 0);

  const rec = (rem: string[]): SearchResult => {
    if (rem.length < 3) return { melds: [], value: 0 };
    const key = rem.map(face).sort().join(',');
    const hit = memo.get(key);
    if (hit) return hit;
    const first = rem[0];
    if (R.wild(first)) return { melds: [], value: 0 }; // only wild-capable cards left (they are sorted last)
    let best = budget-- > 0 ? rec(rem.slice(1)) : { melds: [], value: 0 };
    if (budget > 0) {
      const cands = candidatesWith(first, rem, R)
        .map((cs) => bestMeld(cs, R, value))
        .filter((m): m is MeldShape => !!m)
        .map((m) => ({ m, v: value(m) }))
        .sort((a, b) => b.v - a.v);
      for (const { m, v } of cands) {
        if (budget-- <= 0) break;
        const rest = rec(rem.filter((c) => !m.cards.includes(c)));
        if (v + rest.value > best.value) best = { melds: [m, ...rest.melds], value: v + rest.value };
      }
    }
    memo.set(key, best);
    return best;
  };

  const order = (cs: string[]) => cs.slice().sort((a, b) => flexLast(a) - flexLast(b) || keyOf(a) - keyOf(b));
  let res: SearchResult;
  if (!o.must) {
    res = rec(order(cards));
  } else {
    const must = o.must;
    const rest = cards.filter((c) => c !== must);
    let cands: string[][];
    if (R.wild(must) && !R.canBeNatural(must)) {
      cands = [];
      for (const n of rest) if (!R.wild(n)) cands.push(...candidatesWith(n, cards, R, must));
    } else {
      cands = candidatesWith(must, cards, R);
      if (R.wild(must)) for (const n of rest) if (!R.wild(n)) cands.push(...candidatesWith(n, cards, R, must));
    }
    res = { melds: [], value: -Infinity };
    const tried = new Set<string>();
    for (const cs of cands) {
      const m = bestMeld(cs, R, value);
      if (!m) continue;
      const k = m.cards.map(face).sort().join(',');
      if (tried.has(k)) continue;
      tried.add(k);
      const r = rec(order(cards.filter((c) => !m.cards.includes(c))));
      const v = value(m) + r.value;
      if (v > res.value) res = { melds: [m, ...r.melds], value: v };
      if (budget <= 0) break;
    }
    if (res.value === -Infinity) return { melds: [], value: 0 };
  }
  return { melds: remap(res.melds, cards), value: res.value };
}

const keyOf = (c: string) => (SUITS.indexOf(frSuit(c)) * 20 + frRank(c));
const SUITS = ['s', 'h', 'c', 'd'];

/** Memoised results may hold other physical copies of the same faces: map them back onto `pool`. */
function remap(melds: MeldShape[], pool: string[]): MeldShape[] {
  const left = pool.slice();
  return melds.map((m) => {
    const cards = m.cards.map((c) => {
      let i = left.indexOf(c);
      if (i < 0) i = left.findIndex((x) => face(x) === face(c));
      const got = left[i];
      left.splice(i, 1);
      return got;
    });
    return { ...m, cards };
  });
}

/** Trim melds so that at least `leave` cards stay in a hand of `handSize`, keeping `min` total value. Null if impossible. */
export function trimToLeave(melds: MeldShape[], handSize: number, leave: number, R: MeldRules, value: (m: MeldShape) => number, min = 0): MeldShape[] | null {
  let ms = melds.slice();
  const used = () => ms.reduce((a, m) => a + m.cards.length, 0);
  const total = () => ms.reduce((a, m) => a + value(m), 0);
  let guard = 40;
  while (handSize - used() < leave && guard-- > 0) {
    // try to shave one card off a meld (cheapest loss first)
    let bestI = -1, bestM: MeldShape | null = null, bestLoss = Infinity;
    ms.forEach((m, i) => {
      if (m.cards.length <= 3) return;
      const opts = m.kind === 'run' ? [m.cards.slice(1), m.cards.slice(0, -1)] : m.cards.map((_, k) => m.cards.filter((__, j) => j !== k));
      for (const cs of opts) {
        const nm = bestMeld(cs, R, value);
        if (!nm) continue;
        const loss = value(m) - value(nm);
        if (loss < bestLoss) { bestLoss = loss; bestI = i; bestM = nm; }
      }
    });
    if (bestM) { ms[bestI] = bestM; continue; }
    // drop the least valuable meld
    if (!ms.length) return null;
    let lo = 0;
    ms.forEach((m, i) => { if (value(m) < value(ms[lo])) lo = i; });
    ms = ms.filter((_, i) => i !== lo);
  }
  if (handSize - used() < leave) return null;
  if (total() < min) return null;
  return ms;
}

/** First (card, meld) attachment found. Wild cards are only proposed when allowWild. */
export function findAttach<M extends MeldShape & { id: number }>(hand: string[], melds: M[], R: MeldRules, allowWild: boolean): { meld: number; cards: string[] } | null {
  const order = hand.slice().sort((a, b) => (R.wild(a) ? 1 : 0) - (R.wild(b) ? 1 : 0));
  for (const c of order) {
    if (R.wild(c) && !allowWild && !R.canBeNatural(c)) continue;
    for (const m of melds) {
      const nm = attachTo(m, [c], R);
      if (!nm) continue;
      if (R.wild(c) && !allowWild && nm.wilds.some((i) => nm.cards[i] === c)) continue;
      return { meld: m.id, cards: [c] };
    }
  }
  return null;
}

/** A natural card in hand that frees a swappable wild on the table. */
export function findSwap<M extends MeldShape & { id: number }>(hand: string[], melds: M[], R: MeldRules): { meld: number; card: string } | null {
  for (const m of melds) {
    if (!m.wilds.some((i) => R.swappable(m.cards[i]))) continue;
    for (const c of hand) if (!R.wild(c) && swapWild(m, c, R)) return { meld: m.id, card: c };
  }
  return null;
}

/**
 * Discard heuristic: throw the least useful, highest-value card.
 * Usefulness counts partners in hand for sets and runs, plus table melds it fits.
 */
export function pickDiscard(hand: string[], o: { R: MeldRules; cardValue: (c: string) => number; avoid?: string | null; tableFits?: (c: string) => boolean; feeds?: (c: string) => boolean }): string {
  const { R } = o;
  let best = hand[0], bs = -Infinity;
  for (const c of hand) {
    if (c === o.avoid && hand.length > 1) continue;
    let s: number;
    if (R.wild(c)) s = -1000;
    else {
      const r = frRank(c), su = frSuit(c);
      let partners = 0;
      const seenSuits = new Set<string>();
      for (const d of hand) {
        if (d === c || R.wild(d) && !R.canBeNatural(d)) continue;
        if (face(d) === face(c)) { partners -= 0.5; continue; } // duplicate: one of them is spare
        if (frRank(d) === r && !seenSuits.has(frSuit(d))) { seenSuits.add(frSuit(d)); partners += 1; }
        if (frSuit(d) === su) {
          const dr = frRank(d);
          const gap = Math.min(Math.abs(dr - r), r === 1 ? Math.abs(dr - 14) : 99, dr === 1 ? Math.abs(14 - r) : 99);
          if (gap === 1) partners += 1.2;
          else if (gap === 2) partners += 0.6;
        }
      }
      s = o.cardValue(c) - partners * 9;
      if (o.tableFits?.(c)) s -= 30;
      if (o.feeds?.(c)) s -= 12;
    }
    s += (face(c).charCodeAt(0) % 7) * 0.001; // stable tie-break
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}
