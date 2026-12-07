/**
 * Shared rummy meld logic (Scala 40, Pinnacola): validation of sets and runs with
 * wild cards, attaching to table melds, swapping a joker for the real card.
 *
 * Rank "slots": 1 = ace low, 2..13, 14 = ace high.
 */
import { frRank, frSuit, face, isJoker } from '../../core/cards';
import type { Seat } from '../../core/types';

export interface MeldRules {
  /** Can this card act as a wild? */
  wild(c: string): boolean;
  /** A wild-capable card that may also stand as itself (pinella in its natural spot). */
  canBeNatural(c: string): boolean;
  /** Most wild cards allowed in one meld. */
  maxWild: number;
  /** Allow the 14-card run from ace to ace. */
  fullRun: boolean;
  /** Can this wild card be taken back from a meld by giving the card it stands for? */
  swappable(c: string): boolean;
}

export type MeldKind = 'set' | 'run';

export interface MeldShape {
  kind: MeldKind;
  /** Display order. Runs: ascending slots starting at `rank`. */
  cards: string[];
  /** Set: its rank (1..13). Run: slot of cards[0] (1..14). */
  rank: number;
  /** Run: its suit. Set: null. */
  suit: string | null;
  /** Indexes into `cards` that act as wild. */
  wilds: number[];
}

export interface Meld extends MeldShape {
  id: number;
  owner: Seat;
}

export const SUIT_ORDER = ['s', 'h', 'c', 'd'] as const;
export const slotValue40 = (slot: number) => (slot === 14 ? 11 : slot >= 11 ? 10 : slot);

/** Card the wild at index i stands for: "7h" for a run, "7" (any missing suit) for a set. */
export function repOf(m: MeldShape, i: number): { rank: number; suit: string | null } {
  if (m.kind === 'run') {
    const slot = m.rank + i;
    return { rank: slot === 14 ? 1 : slot, suit: m.suit };
  }
  return { rank: m.rank, suit: null };
}

/** Rank character used for display: 1 -> A, 10 -> 10, 11 -> J... */
export const rankLabel = (r: number) => (r === 1 || r === 14 ? 'A' : r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : String(r));

interface Split { nat: string[]; wild: string[] }

/** All ways to read the cards as naturals / wilds (flexible cards may be either). */
function splits(cards: string[], R: MeldRules): Split[] {
  const fixedNat: string[] = [], fixedWild: string[] = [], flex: string[] = [];
  for (const c of cards) {
    if (!R.wild(c)) fixedNat.push(c);
    else if (R.canBeNatural(c)) flex.push(c);
    else fixedWild.push(c);
  }
  const out: Split[] = [];
  const k = Math.min(flex.length, 6);
  for (let mask = 0; mask < 1 << k; mask++) {
    const nat = fixedNat.slice(), wild = fixedWild.slice();
    flex.forEach((c, i) => ((i < k && mask & (1 << i)) ? nat : wild).push(c));
    if (wild.length <= R.maxWild) out.push({ nat, wild });
  }
  return out;
}

/** Every valid reading of `cards` as a single meld (may be empty). */
export function interpretations(cards: string[], R: MeldRules): MeldShape[] {
  const out: MeldShape[] = [];
  if (cards.length < 3) return out;
  if (new Set(cards).size !== cards.length) return out;
  for (const { nat, wild } of splits(cards, R)) {
    if (nat.some(isJoker) || nat.length === 0) continue;
    // ---- set
    if (cards.length <= 4) {
      const r = frRank(nat[0]);
      const suits = new Set(nat.map(frSuit));
      if (nat.every((c) => frRank(c) === r) && suits.size === nat.length) {
        const sorted = nat.slice().sort((a, b) => SUIT_ORDER.indexOf(frSuit(a) as never) - SUIT_ORDER.indexOf(frSuit(b) as never));
        const all = [...sorted, ...wild];
        out.push({ kind: 'set', cards: all, rank: r, suit: null, wilds: wild.map((_, i) => sorted.length + i) });
      }
    }
    // ---- run
    const suit = frSuit(nat[0]);
    if (!nat.every((c) => frSuit(c) === suit)) continue;
    const L = cards.length;
    if (L > (R.fullRun ? 14 : 13)) continue;
    const aces = nat.filter((c) => frRank(c) === 1);
    const others = nat.filter((c) => frRank(c) !== 1);
    const otherRanks = others.map(frRank);
    if (new Set(otherRanks).size !== otherRanks.length) continue;
    if (aces.length > 2) continue;
    for (let s = 1; s + L - 1 <= 14; s++) {
      const e = s + L - 1;
      if (!otherRanks.every((r) => r >= s && r <= e)) continue;
      const slots: (string | null)[] = Array(L).fill(null);
      others.forEach((c) => (slots[frRank(c) - s] = c));
      // place aces in slot 1 and/or 14
      const aceSlots = [1, 14].filter((x) => x >= s && x <= e);
      if (aceSlots.length < aces.length) continue;
      if (aces.length === 1 && aceSlots.length === 2) {
        // ace could be low or high: only possible in a full 14-run; put it low, wild high
        slots[0] = aces[0];
      } else {
        aces.forEach((c, i) => (slots[aceSlots[i] - s] = c));
      }
      const gaps = slots.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
      if (gaps.length !== wild.length) continue;
      gaps.forEach((gi, k) => (slots[gi] = wild[k]));
      out.push({ kind: 'run', cards: slots as string[], rank: s, suit, wilds: gaps });
    }
  }
  return out;
}

/** Opening value (Scala 40 style): A 11 (1 when low), figures 10, numbers face value; wilds count as the card they replace. */
export function points40(m: MeldShape): number {
  if (m.kind === 'set') return slotValue40(m.rank === 1 ? 14 : m.rank) * m.cards.length;
  let t = 0;
  for (let i = 0; i < m.cards.length; i++) t += slotValue40(m.rank + i);
  return t;
}

/** Best reading of a new meld by a scoring function (ties: first found). */
export function bestMeld(cards: string[], R: MeldRules, score: (m: MeldShape) => number = points40): MeldShape | null {
  let best: MeldShape | null = null, bv = -Infinity;
  for (const m of interpretations(cards, R)) {
    const v = score(m) - m.wilds.length * 1e-3;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}

/** The meld after attaching `add`, keeping every card already on the table in its place. */
export function attachTo(m: MeldShape, add: string[], R: MeldRules, score: (m: MeldShape) => number = points40): MeldShape | null {
  if (!add.length) return null;
  const all = [...m.cards, ...add];
  let best: MeldShape | null = null, bv = -Infinity;
  for (const x of interpretations(all, R)) {
    if (x.kind !== m.kind) continue;
    if (m.kind === 'set') {
      if (x.rank !== m.rank) continue;
      // existing wilds stay wild
      if (!m.wilds.every((i) => x.wilds.includes(x.cards.indexOf(m.cards[i])))) continue;
    } else {
      if (x.suit !== m.suit) continue;
      const fixed = m.cards.every((c, i) => x.cards.indexOf(c) + x.rank === i + m.rank);
      if (!fixed) continue;
    }
    const v = score(x) - x.wilds.length * 1e-3;
    if (v > bv) { bv = v; best = x; }
  }
  return best;
}

/** Replace the swappable wild in `m` with `card` (the real card it stands for). Returns the new meld and the freed wild. */
export function swapWild(m: MeldShape, card: string, R: MeldRules): { meld: MeldShape; freed: string } | null {
  if (R.wild(card) && !R.canBeNatural(card)) return null;
  for (const wi of m.wilds) {
    const w = m.cards[wi];
    if (!R.swappable(w)) continue;
    const rep = repOf(m, wi);
    if (frRank(card) !== rep.rank) continue;
    if (m.kind === 'run' && frSuit(card) !== rep.suit) continue;
    if (m.kind === 'set') {
      const present = m.cards.filter((_, i) => !m.wilds.includes(i)).map(frSuit);
      if (present.includes(frSuit(card))) continue;
    }
    const cards = m.cards.slice();
    cards[wi] = card;
    const wilds = m.wilds.filter((i) => i !== wi);
    const nm: MeldShape = { ...m, cards, wilds };
    if (m.kind === 'set') {
      // re-sort naturals first for display, keep wilds last
      const nat = cards.filter((_, i) => !wilds.includes(i)).sort((a, b) => SUIT_ORDER.indexOf(frSuit(a) as never) - SUIT_ORDER.indexOf(frSuit(b) as never));
      const wl = wilds.map((i) => cards[i]);
      nm.cards = [...nat, ...wl];
      nm.wilds = wl.map((_, i) => nat.length + i);
    }
    return { meld: nm, freed: w };
  }
  return null;
}

/** Cards that `m` would accept one at a time (faces), useful for hints. */
export function canAttachOne(m: MeldShape, c: string, R: MeldRules): boolean {
  return !!attachTo(m, [c], R);
}

/** Longest stretch of natural cards in a run (for Pinnacola's "pinnacola"). */
export function naturalStretch(m: MeldShape): number {
  if (m.kind !== 'run') return 0;
  let best = 0, cur = 0;
  for (let i = 0; i < m.cards.length; i++) {
    if (m.wilds.includes(i)) cur = 0;
    else best = Math.max(best, ++cur);
  }
  return best;
}

/** Sort a hand by suit then rank (jokers last), or by rank then suit. */
export function sortHand(cards: string[], byRank = false, wild?: (c: string) => boolean): string[] {
  const key = (c: string) => {
    if (isJoker(c)) return 1e6 + (face(c) === 'Xr' ? 0 : 1);
    const w = wild && wild(c) ? 5e5 : 0;
    const r = frRank(c) === 1 ? 14 : frRank(c);
    const s = SUIT_ORDER.indexOf(frSuit(c) as never);
    return w + (byRank ? r * 10 + s : s * 100 + r);
  };
  return cards.slice().sort((a, b) => key(a) - key(b) || (a < b ? -1 : 1));
}
