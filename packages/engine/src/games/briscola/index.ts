import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { italianDeck, itRank, itSuit } from '../../core/cards';
import { shuffle } from '../../core/rng';

/** Strength order, strongest first: Asso, 3, Re, Cavallo, Fante, 7..4, 2 */
const STRENGTH = [1, 3, 10, 9, 8, 7, 6, 5, 4, 2];
export const POINTS: Record<number, number> = { 1: 11, 3: 10, 10: 4, 9: 3, 8: 2 };
export const cardPoints = (c: string) => POINTS[itRank(c)] ?? 0;
export const strength = (c: string) => 10 - STRENGTH.indexOf(itRank(c)); // higher = stronger

export interface Play { seat: Seat; card: string }

export interface BriscolaState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  deck: string[]; // deck[0] is the face-up trump card at the bottom; draw from the end
  trump: string;
  hands: string[][];
  trick: Play[];
  turn: Seat;
  piles: string[][];
  played: string[];
  lastTrick: { plays: Play[]; winner: Seat } | null;
  phase: 'play' | 'collect' | 'over';
}

export interface BriscolaView {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  trump: string;
  trumpSuit: string;
  trumpInDeck: boolean;
  deckCount: number;
  trick: Play[];
  turn: Seat;
  phase: BriscolaState['phase'];
  pileCounts: number[];
  played: string[];
  lastTrick: BriscolaState['lastTrick'];
  teams: Seat[][] | null;
  /** Points per seat, only revealed at the end. */
  points: number[] | null;
}

export interface BriscolaAction { card: string }

const teamsFor = (n: number): Seat[][] | null => (n === 4 ? [[0, 2], [1, 3]] : null);

export function trickWinner(plays: Play[], trumpSuit: string): Seat {
  let best = plays[0];
  for (const p of plays.slice(1)) {
    const bs = itSuit(best.card), ps = itSuit(p.card);
    if (ps === bs) {
      if (strength(p.card) > strength(best.card)) best = p;
    } else if (ps === trumpSuit) {
      best = p;
    }
  }
  return best.seat;
}

function seatPoints(s: BriscolaState): number[] {
  return s.piles.map((p) => p.reduce((a, c) => a + cardPoints(c), 0));
}

export const briscola: GameEngine<BriscolaState, BriscolaAction, BriscolaView, {}> = {
  id: 'briscola',
  counts: [2, 3, 4],
  coop: false,
  teams: teamsFor,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    let cards = italianDeck();
    if (n === 3) cards = cards.filter((c) => c !== 'c2');
    const [deck, rng] = shuffle(cards, seed);
    const hands: string[][] = Array.from({ length: n }, () => []);
    for (let r = 0; r < 3; r++) for (let p = 0; p < n; p++) hands[p].push(deck.pop()!);
    return {
      n, players, rng, deck, trump: deck[0], hands, trick: [], turn: 0,
      piles: Array.from({ length: n }, () => []), played: [], lastTrick: null, phase: 'play',
    };
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    const hand = s.hands[seat];
    if (!a || !hand.includes(a.card)) throw new IllegalAction('card not in hand');
    const t = structuredClone(s);
    t.hands[seat] = hand.filter((c) => c !== a.card);
    t.trick.push({ seat, card: a.card });
    if (t.trick.length === t.n) t.phase = 'collect';
    else t.turn = (seat + 1) % t.n;
    return t;
  },

  pending: (s) => (s.phase === 'collect' ? { delay: 1100 } : null),

  step(s) {
    if (s.phase !== 'collect') return s;
    const t = structuredClone(s);
    const winner = trickWinner(t.trick, itSuit(t.trump));
    t.piles[winner].push(...t.trick.map((p) => p.card));
    t.played.push(...t.trick.map((p) => p.card));
    t.lastTrick = { plays: t.trick, winner };
    t.trick = [];
    if (t.deck.length > 0) {
      for (let i = 0; i < t.n; i++) t.hands[(winner + i) % t.n].push(t.deck.pop()!);
    }
    t.turn = winner;
    t.phase = t.hands.every((h) => h.length === 0) ? 'over' : 'play';
    return t;
  },

  view(s, seat) {
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      hand: seat >= 0 ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      trump: s.trump,
      trumpSuit: itSuit(s.trump),
      trumpInDeck: s.deck.length > 0,
      deckCount: s.deck.length,
      trick: s.trick.slice(),
      turn: s.turn,
      phase: s.phase,
      pileCounts: s.piles.map((p) => p.length),
      played: s.played.slice(),
      lastTrick: s.lastTrick,
      teams: teamsFor(s.n),
      points: s.phase === 'over' ? seatPoints(s) : null,
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const pts = seatPoints(s);
    const teams = teamsFor(s.n) ?? pts.map((_, i) => [i]);
    const teamPts = teams.map((tm) => tm.reduce((a, i) => a + pts[i], 0));
    const best = Math.max(...teamPts);
    const top = teams.filter((_, i) => teamPts[i] === best);
    const winners = top.length > 1 ? [] : top[0];
    const scores = pts.map((_, i) => teamPts[teams.findIndex((tm) => tm.includes(i))]);
    return { winners, scores };
  },

  bot(v, seat, rand) {
    return { card: chooseCard(v, seat, rand) };
  },
};

/* ------------------------------------------------------------------ bot */

function chooseCard(v: BriscolaView, seat: Seat, rand: () => number): string {
  const hand = v.hand;
  if (hand.length === 1) return hand[0];
  const T = v.trumpSuit;
  const isT = (c: string) => itSuit(c) === T;
  // "cheapness" of throwing a card away: low points, low strength, non-trump preferred
  const cost = (c: string) => cardPoints(c) * 10 + strength(c) + (isT(c) ? 60 : 0);
  const byCost = hand.slice().sort((a, b) => cost(a) - cost(b));
  const teams = v.teams;
  const partnerOf = (x: Seat) => (teams ? teams.find((t) => t.includes(x))!.find((y) => y !== x)! : -1);
  const partner = partnerOf(seat);

  if (v.trick.length === 0) {
    // Leading: throw the cheapest card; occasionally lead a low trump to draw out others late game.
    const lisci = byCost.filter((c) => !isT(c) && cardPoints(c) === 0);
    if (lisci.length) return lisci[0];
    return byCost[0];
  }

  const tablePts = v.trick.reduce((a, p) => a + cardPoints(p.card), 0);
  const curWinner = trickWinner(v.trick, T);
  const last = v.trick.length === v.n - 1;
  const partnerWinning = partner >= 0 && curWinner === partner;

  if (partnerWinning) {
    // Partner holds the trick: if we're last (or partner's card is strong), add points safely.
    const winningCard = v.trick.find((p) => p.seat === curWinner)!.card;
    const safe = last || isT(winningCard) || strength(winningCard) >= 9;
    if (safe) {
      const load = hand.filter((c) => !isT(c)).sort((a, b) => cardPoints(b) - cardPoints(a))[0];
      if (load && cardPoints(load) > 0) return load;
    }
    return byCost[0];
  }

  // Options that would take the trick right now
  const winners = hand.filter((c) => trickWinner([...v.trick, { seat, card: c }], T) === seat);
  if (winners.length) {
    const cheapestWin = winners.slice().sort((a, b) => cost(a) - cost(b))[0];
    const winsWithoutTrump = !isT(cheapestWin);
    const gain = tablePts + cardPoints(cheapestWin);
    // Take it when it's free (same suit, not a trump) or worth a trump
    const lateGame = v.deckCount <= v.n;
    if (winsWithoutTrump && (last || gain >= 2 || cardPoints(cheapestWin) >= 10)) return cheapestWin;
    if (gain >= 10 || (gain >= 4 && (last || lateGame)) || (lateGame && rand() < 0.3)) return cheapestWin;
  }
  // Otherwise give away the cheapest card (never a carico if avoidable)
  return byCost[0];
}
