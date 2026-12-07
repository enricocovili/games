import { GameEngine, IllegalAction, PlayerInfo, Seat } from '../../core/types';
import { nextRand, shuffle } from '../../core/rng';

/**
 * Quiet Signals (Segnali Silenziosi): an original co-op card game. A night
 * convoy must hit a target number together. Each voyage everyone first raises
 * a lantern announcing the band of the card they will play, then everyone
 * secretly plays one card. The sum must land within the tolerance.
 */

export type Lantern = 'red' | 'amber' | 'green';
export const LANTERNS: Lantern[] = ['red', 'amber', 'green'];
export const BANDS: Record<Lantern, [number, number]> = { red: [1, 5], amber: [6, 10], green: [11, 15] };
export const GOAL = 8;
export const MAX_DAMAGE = 3;
export const HAND = 5;

/** Card codes: "n" + value + "." + copy, e.g. "n12.3". */
export const valOf = (c: string) => parseInt(c.slice(1), 10);
export const bandOf = (v: number): Lantern => (v <= 5 ? 'red' : v <= 10 ? 'amber' : 'green');
export const inBand = (c: string, l: Lantern) => bandOf(valOf(c)) === l;

export function signalDeck(): string[] {
  const out: string[] = [];
  for (let v = 1; v <= 15; v++) for (let k = 1; k <= 4; k++) out.push(`n${v}.${k}`);
  return out;
}

/**
 * Tolerance by voyage (1–3, 4–6, 7+). Two keepers use ±3/±2/±1; bigger convoys
 * get a wider margin, since every extra lantern adds uncertainty.
 */
export const TOLERANCE: Record<number, [number, number, number]> = { 2: [3, 2, 1], 3: [5, 4, 2], 4: [6, 5, 3], 5: [7, 6, 4] };
export const toleranceFor = (voyage: number, n = 2) => (TOLERANCE[n] ?? TOLERANCE[2])[voyage <= 3 ? 0 : voyage <= 6 ? 1 : 2];

/** Every third voyage is foggy. */
export const isFoggy = (voyage: number) => voyage % 3 === 0;

/** Cards a player may play: inside the announced band if they hold one there, otherwise anything. */
export function allowedCards(hand: string[], lantern: Lantern | null): string[] {
  if (!lantern) return hand.slice();
  const ok = hand.filter((c) => inBand(c, lantern));
  return ok.length ? ok : hand.slice();
}

export interface Reveal {
  voyage: number;
  target: number;
  tolerance: number;
  cards: string[];
  lanterns: Lantern[];
  sum: number;
  success: boolean;
}

export interface SignalsState {
  n: number;
  players: PlayerInfo[];
  rng: number;
  deck: string[];
  discard: string[];
  hands: string[][];
  voyage: number;
  target: number;
  tolerance: number;
  /** fog[i] = the seat whose lantern player i cannot see (-1 = clear night). */
  fog: Seat[];
  lanterns: (Lantern | null)[];
  picks: (string | null)[];
  phase: 'lantern' | 'card' | 'reveal' | 'over';
  successes: number;
  damage: number;
  last: Reveal | null;
}

export interface SignalsView {
  n: number;
  me: Seat;
  names: string[];
  hand: string[];
  handCounts: number[];
  deckCount: number;
  voyage: number;
  target: number;
  tolerance: number;
  foggy: boolean;
  /** Which seat's lantern is lost in the fog for me (-1 none). */
  fogged: Seat;
  /** Lanterns as I can see them: mine always; others only once all are raised (and not fogged). */
  lanterns: (Lantern | 'fog' | null)[];
  /** Who already raised a lantern / played a card in the current phase. */
  ready: boolean[];
  myPick: string | null;
  phase: SignalsState['phase'];
  successes: number;
  damage: number;
  last: Reveal | null;
  allowed: string[];
}

export type SignalsAction = { lantern: Lantern } | { card: string };

function drawTo(t: SignalsState, seat: Seat) {
  while (t.hands[seat].length < HAND) {
    if (!t.deck.length) {
      if (!t.discard.length) return;
      [t.deck, t.rng] = shuffle(t.discard, t.rng);
      t.discard = [];
    }
    t.hands[seat].push(t.deck.pop()!);
  }
}

function rnd(t: SignalsState): number {
  const [v, n] = nextRand(t.rng);
  t.rng = n;
  return v;
}

/** New voyage: target = one random card from each hand, nudged by -1..+1 (always reachable within tolerance). */
function startVoyage(t: SignalsState) {
  t.voyage++;
  let sum = 0;
  for (const h of t.hands) sum += valOf(h[Math.floor(rnd(t) * h.length)]);
  sum += Math.floor(rnd(t) * 3) - 1;
  t.target = Math.max(t.n, Math.min(15 * t.n, sum));
  t.tolerance = toleranceFor(t.voyage, t.n);
  t.fog = t.hands.map((_, i) => {
    if (!isFoggy(t.voyage) || t.n < 2) return -1;
    const k = Math.floor(rnd(t) * (t.n - 1));
    return k >= i ? k + 1 : k;
  });
  t.lanterns = Array(t.n).fill(null);
  t.picks = Array(t.n).fill(null);
  t.phase = 'lantern';
}

export const signals: GameEngine<SignalsState, SignalsAction, SignalsView, {}> = {
  id: 'signals',
  counts: [2, 3, 4, 5],
  coop: true,
  defaultOptions: () => ({}),

  setup({ players, seed }) {
    const n = players.length;
    if (!this.counts.includes(n)) throw new IllegalAction('bad player count');
    const [deck, rng] = shuffle(signalDeck(), seed >>> 0);
    const t: SignalsState = {
      n, players, rng, deck, discard: [], hands: Array.from({ length: n }, () => []),
      voyage: 0, target: 0, tolerance: 3, fog: [], lanterns: [], picks: [], phase: 'lantern',
      successes: 0, damage: 0, last: null,
    };
    for (let i = 0; i < n; i++) drawTo(t, i);
    startVoyage(t);
    return t;
  },

  toAct(s) {
    if (s.phase === 'lantern') return s.lanterns.flatMap((l, i) => (l ? [] : [i]));
    if (s.phase === 'card') return s.picks.flatMap((p, i) => (p ? [] : [i]));
    return [];
  },

  apply(s, seat, a) {
    if (!a || typeof a !== 'object') throw new IllegalAction('bad action');
    if (!(seat >= 0 && seat < s.n)) throw new IllegalAction('bad seat');
    if (s.phase === 'lantern') {
      if (!('lantern' in a) || !LANTERNS.includes(a.lantern)) throw new IllegalAction('raise a lantern');
      if (s.lanterns[seat]) throw new IllegalAction('lantern already raised');
      const t = structuredClone(s);
      t.lanterns[seat] = a.lantern;
      if (t.lanterns.every(Boolean)) t.phase = 'card';
      return t;
    }
    if (s.phase === 'card') {
      if (!('card' in a)) throw new IllegalAction('play a card');
      if (s.picks[seat]) throw new IllegalAction('card already chosen');
      if (!s.hands[seat].includes(a.card)) throw new IllegalAction('card not in hand');
      if (!allowedCards(s.hands[seat], s.lanterns[seat]).includes(a.card)) throw new IllegalAction('honest lantern: play inside your band');
      const t = structuredClone(s);
      t.picks[seat] = a.card;
      t.hands[seat] = t.hands[seat].filter((c) => c !== a.card);
      if (t.picks.every(Boolean)) {
        const cards = t.picks as string[];
        const sum = cards.reduce((x, c) => x + valOf(c), 0);
        const success = Math.abs(sum - t.target) <= t.tolerance;
        t.last = { voyage: t.voyage, target: t.target, tolerance: t.tolerance, cards: cards.slice(), lanterns: (t.lanterns as Lantern[]).slice(), sum, success };
        if (success) t.successes++;
        else t.damage++;
        t.phase = 'reveal';
      }
      return t;
    }
    throw new IllegalAction('not now');
  },

  pending: (s) => (s.phase === 'reveal' ? { delay: 2600 } : null),

  step(s) {
    if (s.phase !== 'reveal') return s;
    const t = structuredClone(s);
    t.discard.push(...(t.picks as string[]));
    t.picks = Array(t.n).fill(null);
    if (t.successes >= GOAL || t.damage >= MAX_DAMAGE) {
      t.phase = 'over';
      return t;
    }
    for (let i = 0; i < t.n; i++) drawTo(t, i);
    startVoyage(t);
    return t;
  },

  view(s, seat) {
    const me = seat;
    const revealAll = s.phase === 'reveal' || s.phase === 'over';
    const fogged = me >= 0 && !revealAll ? s.fog[me] ?? -1 : -1;
    const lanterns = s.lanterns.map((l, i) => {
      if (i === me) return l;
      if (revealAll) return l;
      if (s.phase !== 'card') return null; // hidden until everyone has raised one
      return i === fogged ? 'fog' : l;
    });
    const ready = s.phase === 'lantern' ? s.lanterns.map(Boolean) : s.phase === 'card' ? s.picks.map(Boolean) : s.lanterns.map(() => true);
    const hand = me >= 0 ? s.hands[me].slice() : [];
    return {
      n: s.n,
      me,
      names: s.players.map((p) => p.name),
      hand,
      handCounts: s.hands.map((h) => h.length),
      deckCount: s.deck.length,
      voyage: s.voyage,
      target: s.target,
      tolerance: s.tolerance,
      foggy: isFoggy(s.voyage),
      fogged,
      lanterns,
      ready,
      myPick: me >= 0 ? s.picks[me] ?? null : null,
      phase: s.phase,
      successes: s.successes,
      damage: s.damage,
      last: s.last,
      allowed: me >= 0 && s.phase === 'card' && !s.picks[me] ? allowedCards(hand, s.lanterns[me]) : [],
    };
  },

  result(s) {
    if (s.phase !== 'over') return null;
    const win = s.successes >= GOAL;
    return {
      winners: win ? Array.from({ length: s.n }, (_, i) => i) : [],
      coopWin: win,
      detail: { voyages: s.successes, damage: s.damage },
    };
  },

  bot(v, seat, rand) {
    if (v.phase === 'lantern') return { lantern: chooseLantern(v, rand) };
    return { card: chooseCard(v, rand) };
  },
};

/* ------------------------------------------------------------------ bot */

/**
 * The convoy's shared plan: every lantern bounds a player's card; split the target
 * among the players inside those bounds (start from the fair share, then spread the
 * remainder evenly over whoever still has room). Everyone can compute the same plan
 * from the public lanterns; a fogged lantern is assumed to match the fair share.
 */
export function convoyPlan(target: number, lanterns: (Lantern | 'fog' | null)[]): number[] {
  const n = lanterns.length;
  const share = target / n;
  const bounds = lanterns.map((l) => (l && l !== 'fog' ? BANDS[l] : BANDS[bandOf(Math.round(Math.min(15, Math.max(1, share))))]));
  const plan = bounds.map(([lo, hi]) => Math.min(hi, Math.max(lo, share)));
  for (let it = 0; it < 6; it++) {
    const rest = target - plan.reduce((a, b) => a + b, 0);
    if (Math.abs(rest) < 1e-6) break;
    const room = plan.map((p, i) => (rest > 0 ? bounds[i][1] - p : p - bounds[i][0]));
    const open = room.filter((r) => r > 1e-6).length;
    if (!open) break;
    const each = rest / open;
    plan.forEach((p, i) => {
      if (room[i] > 1e-6) plan[i] = Math.min(bounds[i][1], Math.max(bounds[i][0], p + each));
    });
  }
  return plan;
}

function chooseLantern(v: SignalsView, rand: () => number): Lantern {
  const share = v.target / v.n;
  // announce the band of the card closest to my fair share
  let best = v.hand[0], bd = Infinity;
  for (const c of v.hand) {
    const d = Math.abs(valOf(c) - share) + rand() * 0.5;
    if (d < bd) { bd = d; best = c; }
  }
  return bandOf(valOf(best));
}

function chooseCard(v: SignalsView, rand: () => number): string {
  const want = convoyPlan(v.target, v.lanterns)[v.me];
  const opts = v.allowed.length ? v.allowed : v.hand;
  let best = opts[0], bd = Infinity;
  for (const c of opts) {
    const d = Math.abs(valOf(c) - want) + rand() * 0.3;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
