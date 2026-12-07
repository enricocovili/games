import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { frenchDeck, frRank, frSuit, isJoker } from '../../core/cards';
import { shuffle } from '../../core/rng';
import {
  Meld, MeldRules, MeldShape, RummyAct, attachTo, bestMeld, candidatesWith, findAttach, findMelds, findSwap,
  naturalStretch, pickDiscard, swapWild, takeOut, trimToLeave,
} from '../rummy';

/*
 * Pinnacola — the classic Italian rules as described by it.wikipedia and the AGIMEG guide,
 * with the black twos as "pinelle" (see apps/web/src/games/pinnacola/rules.ts):
 * - 108 cards (2 French decks + 4 jokers), 13 each, one card face up starts the discard row (pozzo).
 * - Wilds: the 4 jokers and the 4 black twos (pinelle). Max one wild per meld; a pinella in its
 *   natural place (2 of its suit in a run, or in a set of twos) counts as a natural card.
 * - Turn: draw from the stock, or pick any card of the pozzo taking it together with every card
 *   discarded after it; the chosen card must be melded at once (new meld or attached to your
 *   side's melds). Then meld, attach to your side's melds (partner's only after you have opened),
 *   swap a joker anywhere on the table for the card it stands for (after opening), discard one.
 * - No opening minimum. You must always keep a card to discard; discarding your last card closes
 *   the hand and needs at least one poker and one pinnacola on your side of the table.
 * - Stock exhausted at the end of a turn: the hand ends without a closing bonus.
 * - Scoring: card values (joker 25, pinella 20, ace 15, K-6 10, 5-2 5) on the table count plus,
 *   cards in hand count minus (double if you never opened). Pinnacola (run with >= 7 natural cards
 *   in a row) x2, >= 10 natural cards x3; poker (four of a kind, four suits, no wild) x2. Closing +100,
 *   +200 if the closer laid all their cards in that single turn. Pinnacolone (clean run ace to ace)
 *   +1500 and wins the match. Match to 1500 for pairs, 1000 heads-up.
 */

const HAND_END_DELAY = 5500;
export const PINNACOLONE = 1500;
export const CLOSE_BONUS = 100;

export const isPinella = (c: string) => !isJoker(c) && frRank(c) === 2 && (frSuit(c) === 's' || frSuit(c) === 'c');

export const rulesPin: MeldRules = {
  wild: (c) => isJoker(c) || isPinella(c),
  canBeNatural: isPinella,
  maxWild: 1,
  fullRun: true,
  swappable: isJoker,
};

export function cardValue(c: string): number {
  if (isJoker(c)) return 25;
  if (isPinella(c)) return 20;
  const r = frRank(c);
  if (r === 1) return 15;
  return r >= 6 ? 10 : 5;
}

export const isPoker = (m: MeldShape) => m.kind === 'set' && m.cards.length === 4 && m.wilds.length === 0;
export const isPinnacola = (m: MeldShape) => naturalStretch(m) >= 7;
export const isPinnacolone = (m: MeldShape) => m.kind === 'run' && m.cards.length === 14 && m.wilds.length === 0;
export function meldMult(m: MeldShape): number {
  const st = naturalStretch(m);
  if (st >= 10) return 3;
  if (st >= 7 || isPoker(m)) return 2;
  return 1;
}
export const meldScore = (m: MeldShape) => m.cards.reduce((a, c) => a + cardValue(c), 0) * meldMult(m);

export interface PinTeamSummary {
  melded: number;
  close: number;
  inHand: number;
  pinnacolone: number;
  total: number;
}

export interface PinSummary {
  closer: Seat | null;
  teams: PinTeamSummary[];
  /** Remaining hands, revealed during the end-of-hand pause only. */
  hands: string[][] | null;
  pinnacolone: number | null;
}

export interface PinState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  stock: string[];
  pozzo: string[];
  hands: string[][];
  melds: Meld[];
  nextId: number;
  opened: boolean[];
  /** Did the player in turn open during this turn? (closing "in mano") */
  openedNow: boolean;
  totals: number[];
  target: number;
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  phase: 'play' | 'handEnd' | 'over';
  handNo: number;
  last: PinSummary | null;
  lastAct: RummyAct | null;
  winnerTeam: number | null;
}

export interface PinView {
  n: number;
  me: Seat;
  names: string[];
  teams: Seat[][];
  hand: string[];
  handCounts: number[];
  stockCount: number;
  pozzo: string[];
  melds: Meld[];
  opened: boolean[];
  canClose: boolean[];
  totals: number[];
  target: number;
  dealer: Seat;
  turn: Seat;
  step: 'draw' | 'play';
  phase: PinState['phase'];
  handNo: number;
  last: PinSummary | null;
  lastAct: RummyAct | null;
}

export type PinAction =
  | { t: 'draw' }
  | { t: 'pick'; from: number; cards: string[]; to?: number }
  | { t: 'meld'; cards: string[] }
  | { t: 'attach'; meld: number; cards: string[] }
  | { t: 'swap'; meld: number; card: string }
  | { t: 'discard'; card: string };

export const teamsOf = (n: number): Seat[][] => (n === 4 ? [[0, 2], [1, 3]] : Array.from({ length: n }, (_, i) => [i]));
export const teamOf = (n: number, seat: Seat) => (n === 4 ? seat % 2 : seat);

export function teamCanClose(melds: MeldShape[] & { owner?: Seat }[], n: number, team: number): boolean {
  const mine = (melds as Meld[]).filter((m) => teamOf(n, m.owner) === team);
  return mine.some(isPoker) && mine.some(isPinnacola);
}

function deal(s: PinState): PinState {
  const [deck, rng] = shuffle(frenchDeck(2, 2), s.rng);
  s.rng = rng;
  s.hands = s.hands.map(() => []);
  for (let r = 0; r < 13; r++) for (let p = 0; p < s.n; p++) s.hands[p].push(deck.pop()!);
  s.pozzo = [deck.pop()!];
  s.stock = deck;
  s.melds = [];
  s.opened = s.opened.map(() => false);
  s.openedNow = false;
  s.turn = (s.dealer + 1) % s.n;
  s.step = 'draw';
  s.phase = 'play';
  s.handNo += 1;
  s.lastAct = null;
  return s;
}

function endHand(t: PinState, closer: Seat | null, pinnacolone: number | null) {
  const teams = teamsOf(t.n);
  const sums: PinTeamSummary[] = teams.map((tm, ti) => {
    const melded = t.melds.filter((m) => teamOf(t.n, m.owner) === ti).reduce((a, m) => a + meldScore(m), 0);
    const inHand = tm.reduce((a, s) => a + t.hands[s].reduce((b, c) => b + cardValue(c), 0) * (t.opened[s] ? 1 : 2), 0);
    const close = closer !== null && teamOf(t.n, closer) === ti ? (t.openedNow ? 2 * CLOSE_BONUS : CLOSE_BONUS) : 0;
    const pc = pinnacolone === ti ? PINNACOLONE : 0;
    return { melded, close, inHand, pinnacolone: pc, total: melded + close + pc - inHand };
  });
  sums.forEach((x, ti) => (t.totals[ti] += x.total));
  t.last = { closer, teams: sums, hands: t.hands.map((h) => h.slice()), pinnacolone };
  if (pinnacolone !== null) t.winnerTeam = pinnacolone;
  t.phase = 'handEnd';
}

function checkPinnacolone(t: PinState): number | null {
  const m = t.melds.find(isPinnacolone);
  return m ? teamOf(t.n, m.owner) : null;
}

/** Hand size needed after melding: 1 if the side may close, else 2. */
const leaveFor = (t: PinState, seat: Seat) => (teamCanClose(t.melds, t.n, teamOf(t.n, seat)) ? 1 : 2);

export const pinnacola: GameEngine<PinState, PinAction, PinView, {}> = {
  id: 'pinnacola',
  counts: [2, 4],
  coop: false,
  teams: (n) => (n === 4 ? [[0, 2], [1, 3]] : null),
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const s: PinState = {
      n, players, rng: seed >>> 0, stock: [], pozzo: [], hands: Array.from({ length: n }, () => []), melds: [], nextId: 1,
      opened: Array(n).fill(false), openedNow: false, totals: teamsOf(n).map(() => 0), target: n === 4 ? 1500 : 1000,
      dealer: n - 1, turn: 0, step: 'draw', phase: 'play', handNo: 0, last: null, lastAct: null, winnerTeam: null,
    };
    return deal(s);
  },

  toAct: (s) => (s.phase === 'play' ? [s.turn] : []),

  apply(s, seat, a) {
    if (s.phase !== 'play') throw new IllegalAction('not playing');
    if (seat !== s.turn) throw new IllegalAction('not your turn');
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    const t = structuredClone(s);
    const hand = t.hands[seat];
    const team = teamOf(t.n, seat);
    const myMeld = (id: number) => {
      const i = t.melds.findIndex((m) => m.id === id);
      if (i < 0) throw new IllegalAction('no such meld');
      const m = t.melds[i];
      if (teamOf(t.n, m.owner) !== team) throw new IllegalAction('not your side');
      if (m.owner !== seat && !t.opened[seat]) throw new IllegalAction('open first');
      return i;
    };
    const markOpen = () => { if (!t.opened[seat]) { t.opened[seat] = true; t.openedNow = true; } };
    const after = (): PinState => {
      const pc = checkPinnacolone(t);
      if (pc !== null) { endHand(t, null, pc); return t; }
      if (t.hands[seat].length < leaveFor(t, seat)) throw new IllegalAction('keep a card to discard');
      return t;
    };

    switch (a.t) {
      case 'draw': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        hand.push(t.stock.pop()!);
        t.step = 'play';
        t.lastAct = { seat, t: 'draw' };
        return t;
      }
      case 'pick': {
        if (t.step !== 'draw') throw new IllegalAction('already drawn');
        if (!Number.isInteger(a.from) || a.from < 0 || a.from >= t.pozzo.length) throw new IllegalAction('bad pile position');
        const chosen = t.pozzo[a.from];
        const taken = t.pozzo.slice(a.from);
        if (!Array.isArray(a.cards) || !a.cards.includes(chosen)) throw new IllegalAction('must meld the chosen card');
        const rest = takeOut([...hand, ...taken], a.cards);
        if (a.to !== undefined) {
          const i = myMeld(a.to);
          const nm = attachTo(t.melds[i], a.cards, rulesPin);
          if (!nm) throw new IllegalAction('cards do not fit');
          t.melds[i] = { ...t.melds[i], ...nm };
        } else {
          const m = bestMeld(a.cards, rulesPin, meldScore);
          if (!m) throw new IllegalAction('invalid meld');
          t.melds.push({ ...m, id: t.nextId++, owner: seat });
          markOpen();
        }
        t.pozzo = t.pozzo.slice(0, a.from);
        t.hands[seat] = rest;
        t.step = 'play';
        t.lastAct = { seat, t: 'pick', cards: a.cards.slice(), n: taken.length };
        return after();
      }
      case 'meld': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        const rest = takeOut(hand, a.cards);
        const m = bestMeld(a.cards, rulesPin, meldScore);
        if (!m) throw new IllegalAction('invalid meld');
        t.melds.push({ ...m, id: t.nextId++, owner: seat });
        t.hands[seat] = rest;
        markOpen();
        t.lastAct = { seat, t: 'meld', cards: a.cards.slice() };
        return after();
      }
      case 'attach': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        const i = myMeld(a.meld);
        const rest = takeOut(hand, a.cards);
        const nm = attachTo(t.melds[i], a.cards, rulesPin, meldScore);
        if (!nm) throw new IllegalAction('cards do not fit');
        t.melds[i] = { ...t.melds[i], ...nm };
        t.hands[seat] = rest;
        t.lastAct = { seat, t: 'attach', cards: a.cards.slice() };
        return after();
      }
      case 'swap': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        if (!t.opened[seat]) throw new IllegalAction('open first');
        const i = t.melds.findIndex((m) => m.id === a.meld);
        if (i < 0) throw new IllegalAction('no such meld');
        const rest = takeOut(hand, [a.card]);
        const r = swapWild(t.melds[i], a.card, rulesPin);
        if (!r) throw new IllegalAction('no joker to swap');
        t.melds[i] = { ...t.melds[i], ...r.meld };
        t.hands[seat] = [...rest, r.freed];
        t.lastAct = { seat, t: 'swap', cards: [a.card] };
        return after();
      }
      case 'discard': {
        if (t.step !== 'play') throw new IllegalAction('draw first');
        const rest = takeOut(hand, [a.card]);
        if (rest.length === 0 && !teamCanClose(t.melds, t.n, team)) throw new IllegalAction('need a poker and a pinnacola to close');
        t.hands[seat] = rest;
        t.pozzo.push(a.card);
        t.lastAct = { seat, t: 'discard', cards: [a.card] };
        if (rest.length === 0) { endHand(t, seat, null); return t; }
        if (t.stock.length === 0) { endHand(t, null, null); return t; }
        t.turn = (seat + 1) % t.n;
        t.step = 'draw';
        t.openedNow = false;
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
    if (t.winnerTeam === null) {
      const best = Math.max(...t.totals);
      const tops = t.totals.filter((x) => x === best).length;
      if (best >= t.target && tops === 1) t.winnerTeam = t.totals.indexOf(best);
    }
    if (t.winnerTeam !== null) { t.phase = 'over'; return t; }
    t.dealer = (t.dealer + 1) % t.n;
    return deal(t);
  },

  view(s, seat) {
    return {
      n: s.n,
      me: seat,
      names: s.players.map((p) => p.name),
      teams: teamsOf(s.n),
      hand: seat >= 0 ? s.hands[seat].slice() : [],
      handCounts: s.hands.map((h) => h.length),
      stockCount: s.stock.length,
      pozzo: s.pozzo.slice(),
      melds: structuredClone(s.melds),
      opened: s.opened.slice(),
      canClose: teamsOf(s.n).map((_, ti) => teamCanClose(s.melds, s.n, ti)),
      totals: s.totals.slice(),
      target: s.target,
      dealer: s.dealer,
      turn: s.turn,
      step: s.step,
      phase: s.phase,
      handNo: s.handNo,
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

/* ------------------------------------------------------------------ bot */

/** Search objective: table points, with a nudge toward long runs and full sets. */
const botValue = (m: MeldShape) => meldScore(m) + (m.kind === 'run' ? m.cards.length * 2 : m.cards.length === 4 ? 6 : 0) - m.wilds.length * 6;

export function botMove(v: PinView, seat: Seat): PinAction {
  const R = rulesPin;
  const hand = v.hand;
  const team = teamOf(v.n, seat);
  const opened = v.opened[seat];
  const canAttachTo = (m: Meld) => teamOf(v.n, m.owner) === team && (m.owner === seat || opened);
  const myMelds = v.melds.filter(canAttachTo);
  const oppMelds = v.melds.filter((m) => teamOf(v.n, m.owner) !== team);
  const canClose = v.canClose[team];
  const leave = canClose ? 1 : 2;

  if (v.step === 'draw') {
    let best: { a: PinAction; score: number } | null = null;
    const lo = Math.max(0, v.pozzo.length - 10);
    for (let from = v.pozzo.length - 1; from >= lo; from--) {
      const chosen = v.pozzo[from];
      const taken = v.pozzo.slice(from);
      const pool = [...hand, ...taken];
      const extra = (taken.length - 1) * (v.stockCount > 20 ? 4 : v.stockCount > 8 ? 1 : -4);
      // new meld with the chosen card
      const cands = R.wild(chosen) && !R.canBeNatural(chosen)
        ? pool.filter((c) => !R.wild(c)).flatMap((n) => candidatesWith(n, pool, R, chosen))
        : candidatesWith(chosen, pool, R);
      for (const cs of cands) {
        const m = bestMeld(cs, R, botValue);
        if (!m) continue;
        if (pool.length - cs.length < 2) continue;
        const score = botValue(m) + extra;
        if (!best || score > best.score) best = { a: { t: 'pick', from, cards: cs }, score };
      }
      // attach the chosen card to one of our melds
      if (pool.length - 1 >= 2) {
        for (const m of myMelds) {
          const nm = attachTo(m, [chosen], R, meldScore);
          if (!nm) continue;
          const score = meldScore(nm) - meldScore(m) + 4 + extra;
          if (!best || score > best.score) best = { a: { t: 'pick', from, cards: [chosen], to: m.id }, score };
        }
      }
    }
    if (best && best.score >= 18) return best.a;
    return { t: 'draw' };
  }

  // play step
  const res = findMelds(hand, { R, value: botValue, budget: 2500 });
  if (res.melds.length) {
    const trimmed = trimToLeave(res.melds, hand.length, leave, R, botValue);
    if (trimmed && trimmed.length) return { t: 'meld', cards: trimmed[0].cards };
  }
  if (hand.length - 1 >= leave) {
    const at = findAttach(hand, myMelds, R, hand.length <= 4);
    if (at) return { t: 'attach', meld: at.meld, cards: at.cards };
  }
  if (opened) {
    const sw = findSwap(hand, v.melds, R);
    if (sw) return { t: 'swap', meld: sw.meld, card: sw.card };
  }
  if (hand.length === 1) return { t: 'discard', card: hand[0] };
  const card = pickDiscard(hand, {
    R, cardValue,
    tableFits: (c) => myMelds.some((m) => !!attachTo(m, [c], R)),
    feeds: (c) => oppMelds.some((m) => !!attachTo(m, [c], R)),
  });
  return { t: 'discard', card };
}
