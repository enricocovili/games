import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { IT_SUITS, italianDeck, itRank, itSuit } from '../../core/cards';
import { shuffle } from '../../core/rng';

/**
 * Tressette (traditional rules, 40-card Italian deck, no trumps, must follow suit).
 * 4 players in two teams (partners opposite: seats 0 & 2 vs 1 & 3) or 2 players head to head
 * (10 cards each, the rest is a stock: after every trick the winner draws first, both drawn cards are shown).
 * Sides are always `seat % 2`. Points are counted in thirds: Asso 3/3, every 3, 2, Re, Cavallo, Fante 1/3,
 * the last trick 3/3; each side's thirds are rounded down, so a hand is worth 11 points.
 * Optional accusi (declarations, made automatically when a player plays their first card of the hand):
 * napoletana (Asso, 2, 3 of a suit) 3 points, three 3s / 2s / Assi 3 points, all four 4 points.
 */

export const TARGETS = [21, 31] as const;

/** Ranks, strongest first: 3, 2, Asso, Re, Cavallo, Fante, 7, 6, 5, 4. */
const ORDER = [3, 2, 1, 10, 9, 8, 7, 6, 5, 4];
/** Higher = stronger (3 is 10, 4 is 1). */
export const strength = (c: string) => 10 - ORDER.indexOf(itRank(c));
/** Card value in thirds of a point: Asso 3, 3/2/figures 1, the rest 0. */
export function thirdsOf(c: string): number {
  const r = itRank(c);
  if (r === 1) return 3;
  if (r === 2 || r === 3 || r >= 8) return 1;
  return 0;
}
export const LAST_TRICK_THIRDS = 3;

export interface TressetteOptions {
  /** Points to win the match (default 21). */
  target?: number;
  /** Play with accusi (declarations). Default off. */
  accusi?: boolean;
}

export interface Play { seat: Seat; card: string }

export type AccusoKind = 'napoletana' | 'three' | 'four';
export interface Accuso {
  seat: Seat;
  kind: AccusoKind;
  /** napoletana: the suit; three/four: the rank (1, 2 or 3). */
  suit?: string;
  rank?: number;
  cards: string[];
  points: number;
}

export interface SideTally {
  /** Thirds from the cards taken (without the last trick). */
  thirds: number;
  lastTrick: boolean;
  /** Points from the cards and last trick, rounded down. */
  cardPoints: number;
  accusi: number;
  /** Points earned this hand. */
  points: number;
}

export interface HandSummary {
  hand: number;
  sides: SideTally[];
  /** Running totals after this hand. */
  totals: number[];
}

export interface TressetteState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  target: number;
  accusiOn: boolean;
  handNo: number;
  dealer: Seat;
  /** Stock (2 players only), drawn from the end. */
  deck: string[];
  hands: string[][];
  trick: Play[];
  turn: Seat;
  /** Cards taken, per side. */
  piles: string[][];
  /** Cards played in finished tricks this hand (public). */
  played: string[];
  lastTrick: { plays: Play[]; winner: Seat } | null;
  /** Suits each seat has shown to be out of this hand (failed to follow). */
  voids: string[][];
  /** Cards publicly known to be in each seat's hand (declared accusi, cards drawn face up in 2-player). */
  shown: string[][];
  /** Cards drawn after the last trick (2 players), in drawing order. */
  draws: Play[] | null;
  /** Every accuso of this hand; `declared` once its owner has played their first card. */
  accusi: (Accuso & { declared: boolean })[];
  scores: number[];
  summary: HandSummary | null;
  phase: 'play' | 'collect' | 'summary' | 'over';
}

export interface TressetteView {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  deckCount: number;
  trick: Play[];
  turn: Seat;
  dealer: Seat;
  handNo: number;
  phase: TressetteState['phase'];
  /** Cards I may play now (empty when it is not my turn). */
  legal: string[];
  played: string[];
  lastTrick: TressetteState['lastTrick'];
  voids: string[][];
  shown: string[][];
  draws: Play[] | null;
  /** Declared accusi, plus my own (even before I declare them). */
  accusi: Accuso[];
  accusiOn: boolean;
  /** Per side (side = seat % 2): cards and thirds taken so far this hand. */
  pileCounts: number[];
  thirds: number[];
  scores: number[];
  target: number;
  teams: Seat[][] | null;
  summary: HandSummary | null;
}

export interface TressetteAction { card: string }

const teamsFor = (n: number): Seat[][] | null => (n === 4 ? [[0, 2], [1, 3]] : null);
export const sideOf = (seat: Seat) => seat % 2;

/* ------------------------------------------------------------ rules */

/** Cards that may be played: you must follow the suit led if you can. */
export function legalCards(hand: readonly string[], trick: readonly Play[]): string[] {
  if (!trick.length) return hand.slice();
  const led = itSuit(trick[0].card);
  const follow = hand.filter((c) => itSuit(c) === led);
  return follow.length ? follow : hand.slice();
}

/** The highest card of the suit led takes the trick. */
export function trickWinner(plays: readonly Play[]): Seat {
  const led = itSuit(plays[0].card);
  let best = plays[0];
  for (const p of plays.slice(1)) if (itSuit(p.card) === led && strength(p.card) > strength(best.card)) best = p;
  return best.seat;
}

/** Accusi in a hand (before any card is played). Cards may count in more than one accuso. */
export function findAccusi(hand: readonly string[], seat: Seat = 0): Accuso[] {
  const out: Accuso[] = [];
  for (const s of IT_SUITS) {
    const cards = [s + '1', s + '2', s + '3'];
    if (cards.every((c) => hand.includes(c))) out.push({ seat, kind: 'napoletana', suit: s, cards, points: 3 });
  }
  for (const r of [3, 2, 1]) {
    const cards = hand.filter((c) => itRank(c) === r);
    if (cards.length === 4) out.push({ seat, kind: 'four', rank: r, cards, points: 4 });
    else if (cards.length === 3) out.push({ seat, kind: 'three', rank: r, cards, points: 3 });
  }
  return out;
}

/** Score a finished hand. `piles` per side, `last` = side that took the last trick, `accusi` points per side. */
export function scoreHand(piles: string[][], last: number, accusi: number[] = [0, 0]): SideTally[] {
  return piles.map((p, i) => {
    const thirds = p.reduce((a, c) => a + thirdsOf(c), 0);
    const lastTrick = i === last;
    const cardPoints = Math.floor((thirds + (lastTrick ? LAST_TRICK_THIRDS : 0)) / 3);
    return { thirds, lastTrick, cardPoints, accusi: accusi[i], points: cardPoints + accusi[i] };
  });
}

/* ------------------------------------------------------------ dealing */

function dealHand(t: TressetteState) {
  const [deck, rng] = shuffle(italianDeck(), t.rng);
  t.rng = rng;
  t.hands = Array.from({ length: t.n }, () => []);
  for (let r = 0; r < 10; r++) for (let i = 1; i <= t.n; i++) t.hands[(t.dealer + i) % t.n].push(deck.pop()!);
  t.deck = deck; // 20 cards left with 2 players, none with 4
  t.trick = [];
  t.piles = [[], []];
  t.played = [];
  t.lastTrick = null;
  t.voids = Array.from({ length: t.n }, () => []);
  t.shown = Array.from({ length: t.n }, () => []);
  t.draws = null;
  t.accusi = t.accusiOn ? t.hands.flatMap((h, seat) => findAccusi(h, seat).map((a) => ({ ...a, declared: false }))) : [];
  t.summary = null;
  t.turn = (t.dealer + 1) % t.n;
  t.phase = 'play';
}

const matchOver = (scores: number[], target: number) => Math.max(...scores) >= target && scores[0] !== scores[1];

/* ------------------------------------------------------------ engine */

export const tressette: GameEngine<TressetteState, TressetteAction, TressetteView, TressetteOptions> = {
  id: 'tressette',
  counts: [2, 4],
  coop: false,
  teams: teamsFor,
  defaultOptions: () => ({ target: 21, accusi: false }),

  setup({ players, seed, options }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const target = Number.isInteger(options?.target) && options.target! > 0 ? options.target! : 21;
    const s: TressetteState = {
      n, players, rng: seed >>> 0, target, accusiOn: !!options?.accusi, handNo: 1, dealer: n - 1,
      deck: [], hands: [], trick: [], turn: 0, piles: [[], []], played: [], lastTrick: null, voids: [], shown: [],
      draws: null, accusi: [], scores: [0, 0], summary: null, phase: 'play',
    };
    dealHand(s);
    return s;
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a.card !== 'string') throw new IllegalAction('bad action');
    const hand = s.hands[seat];
    if (!hand.includes(a.card)) throw new IllegalAction('card not in hand');
    if (!legalCards(hand, s.trick).includes(a.card)) throw new IllegalAction('you must follow suit');
    const t = structuredClone(s);
    // Accusi are declared with the first card of the hand.
    if (hand.length === 10 && t.played.length + t.trick.length < t.n) {
      for (const ac of t.accusi) {
        if (ac.seat === seat && !ac.declared) {
          ac.declared = true;
          for (const c of ac.cards) if (!t.shown[seat].includes(c)) t.shown[seat].push(c);
        }
      }
    }
    if (t.trick.length) {
      const led = itSuit(t.trick[0].card);
      if (itSuit(a.card) !== led && !t.voids[seat].includes(led)) t.voids[seat].push(led);
    }
    t.hands[seat] = hand.filter((c) => c !== a.card);
    t.shown[seat] = t.shown[seat].filter((c) => c !== a.card);
    t.trick.push({ seat, card: a.card });
    if (t.trick.length === t.n) t.phase = 'collect';
    else t.turn = (seat + 1) % t.n;
    return t;
  },

  pending(s) {
    if (s.phase === 'collect') return { delay: 1100 };
    if (s.phase === 'summary') return { delay: 5000 };
    return null;
  },

  step(s) {
    if (s.phase === 'collect') {
      const t = structuredClone(s);
      const winner = trickWinner(t.trick);
      t.piles[sideOf(winner)].push(...t.trick.map((p) => p.card));
      t.played.push(...t.trick.map((p) => p.card));
      t.lastTrick = { plays: t.trick, winner };
      t.trick = [];
      t.draws = null;
      if (t.deck.length) {
        // 2 players: winner draws first; both drawn cards are shown.
        t.draws = [];
        for (let i = 0; i < t.n && t.deck.length; i++) {
          const seat = (winner + i) % t.n;
          const c = t.deck.pop()!;
          t.hands[seat].push(c);
          t.shown[seat].push(c);
          t.draws.push({ seat, card: c });
        }
      }
      t.turn = winner;
      if (t.hands.every((h) => h.length === 0)) {
        const acc = [0, 0];
        for (const ac of t.accusi) acc[sideOf(ac.seat)] += ac.points;
        const sides = scoreHand(t.piles, sideOf(winner), acc);
        t.scores = t.scores.map((v, i) => v + sides[i].points);
        t.summary = { hand: t.handNo, sides, totals: t.scores.slice() };
        t.phase = 'summary';
      } else {
        t.phase = 'play';
      }
      return t;
    }
    if (s.phase === 'summary') {
      const t = structuredClone(s);
      if (matchOver(t.scores, t.target)) { t.phase = 'over'; return t; }
      t.handNo++;
      t.dealer = (t.dealer + 1) % t.n;
      dealHand(t);
      return t;
    }
    return s;
  },

  view(s, seat) {
    const mine = seat >= 0 && s.phase === 'play' && s.turn === seat;
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: seat >= 0 ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      deckCount: s.deck.length,
      trick: s.trick.map((p) => ({ ...p })),
      turn: s.turn,
      dealer: s.dealer,
      handNo: s.handNo,
      phase: s.phase,
      legal: mine ? legalCards(s.hands[seat], s.trick) : [],
      played: s.played.slice(),
      lastTrick: s.lastTrick ? structuredClone(s.lastTrick) : null,
      voids: s.voids.map((x) => x.slice()),
      shown: s.shown.map((x) => x.slice()),
      draws: s.draws ? s.draws.map((p) => ({ ...p })) : null,
      accusi: s.accusi.filter((a) => a.declared || a.seat === seat).map(({ declared: _d, ...a }) => structuredClone(a)),
      accusiOn: s.accusiOn,
      pileCounts: s.piles.map((p) => p.length),
      thirds: s.piles.map((p) => p.reduce((a, c) => a + thirdsOf(c), 0)),
      scores: s.scores.slice(),
      target: s.target,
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
    return { card: chooseCard(v, seat, rand) };
  },
};

/* ------------------------------------------------------------ bot */

/** How much a card is worth keeping as a future trick-winner (3s and 2s are the strongest cards). */
const keepValue = (c: string) => (itRank(c) === 3 ? 12 : itRank(c) === 2 ? 11 : 0);
/** Value of giving a card to a trick our side will take ("caricare"). */
const loadValue = (c: string) => thirdsOf(c) * 10 - keepValue(c) - strength(c) * 0.1;
/** Cost of giving a card to a trick the opponents take. */
const lossValue = (c: string) => thirdsOf(c) * 10 + keepValue(c) + strength(c) * 0.1;

export function chooseCard(v: TressetteView, seat: Seat, rand: () => number): string {
  const legal = v.legal.length ? v.legal : legalCards(v.hand, v.trick);
  if (legal.length === 1) return legal[0];
  const n = v.n;
  const mySide = sideOf(seat);
  const isOpp = (x: Seat) => sideOf(x) !== mySide;

  // Where can each unseen card be? Cards shown by a seat are known to be there.
  const shownBy = new Map<string, Seat>();
  v.shown.forEach((cs, s) => { if (s !== seat) for (const c of cs) shownBy.set(c, s); });
  const gone = new Set([...v.played, ...v.trick.map((p) => p.card)]);
  const mine = new Set(v.hand);
  /** Could seat `o` hold card `c`? */
  const mayHold = (o: Seat, c: string) => {
    if (gone.has(c) || mine.has(c)) return false;
    const at = shownBy.get(c);
    if (at !== undefined) return at === o;
    return !v.voids[o].includes(itSuit(c));
  };
  const stronger = (c: string) =>
    Array.from({ length: 10 }, (_, i) => itSuit(c) + (i + 1)).filter((x) => strength(x) > strength(c));
  /** Nobody else can still hold a stronger card of this suit. */
  const isBoss = (c: string) => stronger(c).every((x) => gone.has(x) || mine.has(x));
  /** Seats still to play after me in this trick. */
  const after = Array.from({ length: n - 1 - v.trick.length }, (_, i) => (seat + 1 + i) % n);
  /** Could an opponent still to play beat `c` (a card of the suit led)? */
  const beatable = (c: string) => after.some((o) => isOpp(o) && stronger(c).some((x) => mayHold(o, x)));
  const lastTrickNear = v.hand.length <= 2;
  const jitter = () => rand() * 0.01;
  const pick = (cards: string[], score: (c: string) => number) => {
    let best = cards[0], bs = -Infinity;
    for (const c of cards) {
      const sc = score(c) + jitter();
      if (sc > bs) { bs = sc; best = c; }
    }
    return best;
  };

  /* ---- leading */
  if (!v.trick.length) {
    const bySuit = new Map<string, string[]>();
    for (const c of v.hand) bySuit.set(itSuit(c), [...(bySuit.get(itSuit(c)) ?? []), c]);
    const outstanding = (suit: string) =>
      Array.from({ length: 10 }, (_, i) => suit + (i + 1)).filter((x) => !gone.has(x) && !mine.has(x));
    return pick(legal, (c) => {
      const suit = itSuit(c);
      const len = bySuit.get(suit)!.length;
      const out = outstanding(suit);
      if (isBoss(c)) {
        // A sure winner: cash it while the others still hold cards (and points) of the suit.
        let sc = 10 + (out.length ? 3 : 0) + out.reduce((a, x) => a + thirdsOf(x), 0) * 0.5;
        // Prefer cashing the more vulnerable boss (an Asso) first, keep the 3s as entries.
        sc += thirdsOf(c) === 3 ? 2 : 0;
        // Near the end, keep a sure winner for the last trick if the other card is weak.
        if (lastTrickNear && v.hand.some((x) => x !== c && !isBoss(x))) sc -= 4;
        return sc;
      }
      // Not a sure winner: lead low from a long suit, never expose points needlessly.
      let sc = -lossValue(c) + len * 1.2;
      // Leading low toward a suit where I hold the 3 or 2 ("busso") keeps the big cards for later.
      if (bySuit.get(suit)!.some((x) => x !== c && keepValue(x) > 0)) sc += 1.5;
      // Lone Asso or figure: leading it just gives it away.
      if (len === 1 && thirdsOf(c) > 0) sc -= 6;
      return sc;
    });
  }

  /* ---- following or discarding */
  const led = itSuit(v.trick[0].card);
  const curWinner = trickWinner(v.trick);
  const winCard = v.trick.find((p) => p.seat === curWinner)!.card;
  const ours = !isOpp(curWinner);
  const tableThirds = v.trick.reduce((a, p) => a + thirdsOf(p.card), 0);
  const following = itSuit(legal[0]) === led;

  if (ours && !beatable(winCard)) {
    // Partner holds the trick for sure: load it with points.
    return pick(legal, loadValue);
  }

  if (following) {
    const safe = legal.filter((c) => strength(c) > strength(winCard) && !beatable(c));
    if (safe.length) {
      // Win with an Asso when it is safe (it is the card most at risk later), otherwise with the weakest sure winner.
      const best = pick(safe, (c) => thirdsOf(c) * 5 - strength(c));
      const gain = tableThirds + thirdsOf(best);
      const free = keepValue(best) === 0;
      if (ours ? gain >= 1 || free : free || gain >= 2 || lastTrickNear) return best;
    }
    // Can't (or needn't) take it: play the cheapest card.
    return pick(legal, (c) => -lossValue(c));
  }

  // Discarding (out of the suit led) while the trick isn't safely ours: throw the least useful card,
  // preferring suits where I hold no strength (lone lisci).
  const bySuitLen = (suit: string) => v.hand.filter((x) => itSuit(x) === suit).length;
  return pick(legal, (c) => -lossValue(c) - (bySuitLen(itSuit(c)) === 1 && thirdsOf(c) === 0 ? -0.5 : 0));
}
